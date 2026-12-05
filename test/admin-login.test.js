'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { AdminLogin } = require('../lib/admin-login');
const config = require('../admin/jsonConfig.json');
const metadata = require('../io-package.json');
const credentials = () => ({ email: 'test@example.invalid', password: ' secret " \\ ${notCode} ', confirmed: true });

function fixture(t, commit = async () => true, settings = {}) {
    let child, spawnOptions;
    const manager = new AdminLogin(commit, { ...settings, fork: (file, args, options) => {
        spawnOptions = { file, args, options };
        child = new EventEmitter();
        child.sent = [];
        child.send = value => child.sent.push(value);
        child.kill = () => { child.killed = true; child.emit('exit', 0); };
        return child;
    } });
    t.after(() => manager.stop());
    return { manager, child: () => child, options: () => spawnOptions };
}

test('Admin login preserves one worker across wrong code retry and commits before returning success', async t => {
    const writes = [];
    const f = fixture(t, async (...values) => { writes.push(values); return true; });
    const response = f.manager.begin(credentials());
    assert.deepEqual(f.options().args, []);
    assert.deepEqual(f.options().options.stdio, ['ignore', 'ignore', 'ignore', 'ipc']);
    assert.equal(f.child().sent[0].password, credentials().password);
    assert.equal(writes.length, 0);
    f.child().emit('message', { type: 'challenge' });
    const codeScreen = await response;
    const id = codeScreen.native._loginId;
    assert.equal(codeScreen.native._loginStage, 'code');
    assert.equal(codeScreen.native._loginPassword, '');
    const retry = f.manager.code({ id, code: '000001' });
    f.child().emit('message', { type: 'challenge', retry: true });
    assert.equal((await retry).native._loginId, id);
    assert.equal(writes.length, 0);
    const verified = f.manager.code({ id, code: '012345' });
    assert.equal(f.child().sent.at(-1).code, '012345');
    f.child().emit('message', { type: 'authenticated', token: 'private-token', systemId: 'independent' });
    const result = await verified;
    assert.deepEqual(writes, [['private-token', 'independent']]);
    assert.match(result.native._loginMessage, /erfolgreich/);
    assert.equal(result.native._loginId, '');
    assert.equal(f.child().killed, true);
    assert.equal(JSON.stringify([codeScreen, result]).includes('private-token'), false);
    assert.equal(JSON.stringify([codeScreen, result]).includes(credentials().password), false);
});

test('cancel, expiry and worker crash never commit a replacement', async t => {
    for (const action of ['cancel', 'expire', 'crash']) {
        const f = fixture(t, () => assert.fail('Unexpected commit'), { requestMs: 20 });
        const begun = f.manager.begin(credentials());
        if (action === 'expire') {
            assert.match((await begun).native._loginMessage, /abgelaufen/);
        } else if (action === 'crash') {
            f.child().emit('exit', 1);
            assert.match((await begun).native._loginMessage, /fehlgeschlagen/);
        } else {
            f.child().emit('message', { type: 'challenge' });
            const id = (await begun).native._loginId;
            assert.match(f.manager.cancel(id).native._loginMessage, /abgebrochen/);
        }
        f.child().emit('message', { type: 'authenticated', token: 'late', systemId: 'late' });
        assert.equal(f.manager.active, null);
    }
});

test('confirmation and challenge ownership are checked server-side', async t => {
    const f = fixture(t, () => assert.fail('Unexpected commit'));
    const invalid = await f.manager.begin({ ...credentials(), confirmed: false });
    assert.match(invalid.native._loginMessage, /Bestätigung/);
    assert.equal(f.child(), undefined);
    const begun = f.manager.begin(credentials());
    f.child().emit('message', { type: 'challenge' });
    const id = (await begun).native._loginId;
    assert.match((await f.manager.code({ id: 'other-tab', code: '123456' })).native._loginMessage, /abgelaufen/);
    f.manager.cancel('other-tab');
    assert.equal(f.manager.active.id, id);
    assert.match((await f.manager.begin(credentials())).error, /bereits/);
    const badCode = await f.manager.code({ id, code: '123' });
    assert.match(badCode.result, /sechsstelligen/);
    assert.equal(f.child().sent.length, 1);
});

test('failed persistence never returns success or raw error text', async t => {
    const f = fixture(t, async () => { throw Error('private password/token/disk path'); });
    const response = f.manager.begin(credentials());
    f.child().emit('message', { type: 'authenticated', token: 'secret', systemId: 'new' });
    const result = await response;
    assert.match(result.native._loginMessage, /fehlgeschlagen/);
    assert.equal(JSON.stringify(result).includes('private'), false);
});

test('shutdown waits for a started commit and cannot cancel halfway through a write', async t => {
    let finish;
    const f = fixture(t, () => new Promise(resolve => { finish = resolve; }));
    const response = f.manager.begin(credentials());
    const id = f.manager.active.id;
    f.child().emit('message', { type: 'authenticated', token: 'secret', systemId: 'new' });
    await Promise.resolve();
    assert.match(f.manager.cancel(id).error, /bereits/);
    let stopped = false;
    const stopping = f.manager.stop().then(() => { stopped = true; });
    await Promise.resolve();
    assert.equal(stopped, false);
    finish(false);
    assert.match((await response).native._loginMessage, /noch nicht starten/);
    await stopping;
    assert.equal(stopped, true);
});

test('real child IPC completes the two-step Admin handshake without exposing the token', async t => {
    let saved;
    const manager = new AdminLogin(async (...values) => { saved = values; return true; }, {
        workerFile: path.join(__dirname, 'fixtures/admin-login.cjs'),
    });
    t.after(() => manager.stop());
    const challenge = await manager.begin(credentials());
    const result = await manager.code({ id: challenge.native._loginId, code: '012345' });
    assert.deepEqual(saved, ['fixture-token', 'fixture-identity']);
    assert.match(result.native._loginMessage, /erfolgreich/);
    assert.equal(JSON.stringify(result).includes('fixture-token'), false);
});

test('Admin payload safely round-trips special characters and transient credentials are excluded from native', () => {
    const data = { _loginEmail: 'test@example.invalid', _loginPassword: ' " \\ ` ${injection} \n\t ', _loginConfirm: true };
    const pattern = config.items._loginStart.jsonData;
    // JSONConfig evaluates its documented patterns as template strings. Check
    // that user input remains runtime data, including JSON-sensitive characters.
    const json = new Function('data', `return \`${pattern}\`;`)(data);
    assert.deepEqual(JSON.parse(json), { email: data._loginEmail, password: data._loginPassword, confirmed: true });
    for (const attr of ['_loginEmail', '_loginPassword', '_loginCode', '_loginId', '_loginStage']) {
        assert.equal(config.items[attr].doNotSave, true);
        assert.equal(Object.hasOwn(metadata.native, attr), false);
    }
    assert.equal(config.items._loginCode.type, 'text'); // leading zeros survive
    assert.equal(metadata.common.messagebox, true);
});
