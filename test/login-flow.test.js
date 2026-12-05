'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loginFlow } = require('../lib/login-flow');
const { SessionStore } = require('../lib/session-store');

test('login, 2FA retry, runtime token rotation and restart retain the same independent identity', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-login-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const file = path.join(directory, 'session.json');
    const createStore = () => new SessionStore(file,
        value => Buffer.from(value).toString('base64'), value => Buffer.from(value, 'base64').toString());
    const store = createStore();
    await store.open('old-config');
    const previousIdentity = store.data.systemId;
    let options, creations = 0;
    const codes = [];
    const credentials = { email: 'test@example.invalid', password: ' secret with spaces ' };
    await loginFlow({ credentials, store, configuredToken: 'old-config',
        createClient: value => {
            creations++; options = value;
            assert.equal(value.password, ' secret with spaces ');
            return { using2fa: true,
                async getCurrentAuth() { throw Error('private response'); },
                async getAuth(code) {
                    codes.push(code);
                    if (code === 'wrong') throw Error('private response');
                    return { refresh_token: 'login-token' };
                },
            };
        }, requestCode: async attempt => attempt ? 'correct' : 'wrong',
    });
    assert.equal(creations, 1);
    assert.deepEqual(codes, ['wrong', 'correct']);
    assert.notEqual(options.systemId, previousIdentity);
    assert.equal(store.data.systemId, options.systemId);
    assert.equal(credentials.password, '');
    assert.equal(options.password, '');
    assert.equal(await createStore().open('old-config'), 'login-token');
    await store.updateToken('full-runtime-session-with-pnc');
    const restarted = createStore();
    assert.equal(await restarted.open('old-config'), 'full-runtime-session-with-pnc');
    assert.equal(restarted.data.systemId, options.systemId);
    assert.equal((await fs.readFile(file, 'utf8')).includes('secret with spaces'), false);
    const backups = (await fs.readdir(directory)).filter(x => x.includes('.before-login-'));
    assert.equal(backups.length, 1);
    const backup = JSON.parse(await fs.readFile(path.join(directory, backups[0]), 'utf8'));
    assert.equal(backup.systemId, previousIdentity);
    assert.equal((await fs.stat(path.join(directory, backups[0]))).mode & 0o777, 0o600);
});

test('authentication without a 2FA challenge is accepted without requesting a code', async () => {
    let persisted;
    await loginFlow({ credentials: {}, identity: 'new-client',
        createClient: () => ({ getCurrentAuth: async () => ({ refresh_token: 'token' }) }),
        requestCode: () => assert.fail('Unexpected code request'),
        store: { createFromLogin: async (...args) => { persisted = args; } },
    });
    assert.deepEqual(persisted, ['token', 'new-client', '']);
});

test('failed or cancelled login never overwrites the existing session or exposes private errors', async () => {
    for (const mode of ['failure', 'cancel', 'wrongCodes']) {
        let attempts = 0;
        const credentials = { password: 'private' };
        await assert.rejects(loginFlow({ credentials,
            createClient: () => ({ using2fa: mode !== 'failure',
                async getCurrentAuth() { throw Error('password/token/private'); },
                async getAuth() { attempts++; throw Error('private code'); },
            }), requestCode: async () => mode === 'cancel' ? '' : 'wrong',
            store: { createFromLogin: () => assert.fail('Must not replace session') },
        }), error => ['loginFailed', 'loginCancelled'].includes(error.message));
        assert.equal(credentials.password, '');
        assert.equal(attempts, mode === 'wrongCodes' ? 3 : 0);
    }
});

test('login with no configured token can restart from its encrypted saved session', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-empty-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const create = () => new SessionStore(path.join(directory, 'session.json'), x => `encrypted:${x}`, x => x.slice(10));
    assert.equal(await create().open(''), null);
    await create().createFromLogin('new-token', 'same-identity');
    const reopened = create();
    assert.equal(await reopened.open(''), 'new-token');
    assert.equal(reopened.data.systemId, 'same-identity');
});
