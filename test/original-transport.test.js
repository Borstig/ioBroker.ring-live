'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { OriginalTransport } = require('../lib/original-transport');
const path = require('node:path');
function fixture(overrides = {}) {
    const child = new EventEmitter();
    child.connected = true;
    child.sent = [];
    child.send = message => {
        child.sent.push(message);
        if (message.type === 'stop') setImmediate(() => child.emit('exit', 0));
    };
    child.kill = () => { child.connected = false; setImmediate(() => child.emit('exit', 1)); };
    const events = [];
    const sink = Object.fromEntries(['saveToken', 'devices', 'raw', 'notification', 'diagnostic', 'ready', 'failure']
        .map(key => [key, async () => { events.push(key); }]));
    const transport = new OriginalTransport({ ...sink, ...overrides }, {
        fork: (file, args, options) => {
            assert.deepEqual(options.stdio, ['ignore', 'ignore', 'ignore', 'ipc']);
            assert.equal(options.env.DEBUG, '');
            assert.equal(args.includes('synthetic-secret'), false);
            return child;
        },
    });
    const start = () => transport.start({ refreshToken: 'synthetic-secret', systemId: 'independent-test-system' });
    return { child, transport, events, start };
}

test('renewed token is acknowledged only after storage, and event messages keep ordering', async () => {
    let release;
    const f = fixture({ saveToken: () => new Promise(resolve => { release = resolve; }) });
    const started = f.start();
    f.child.emit('message', { type: 'token', id: 1, token: 'synthetic-rotated' });
    f.child.emit('message', { type: 'devices', devices: [] });
    f.child.emit('message', { type: 'notification', eventId: '123' });
    f.child.emit('message', { type: 'ready' });
    await Promise.resolve();
    assert.equal(f.child.sent.some(x => x.type === 'tokenSaved'), false);
    assert.deepEqual(f.events, []);
    release();
    await started;
    assert.equal(f.child.sent.some(x => x.type === 'tokenSaved' && x.id === 1), true);
    assert.deepEqual(f.events, ['devices', 'notification', 'ready']);
    await f.transport.stop();
});

test('session storage failure stops the runtime and never confirms persistence', async () => {
    const f = fixture({ saveToken: async () => { throw Error('private storage detail'); } });
    const started = f.start();
    f.child.emit('message', { type: 'token', id: 9, token: 'synthetic-private-token' });
    await assert.rejects(started, /processingFailed/);
    assert.equal(f.child.sent.some(x => x.type === 'tokenSaved'), false);
    await f.transport.stop();
});

test('worker crash changes readiness into a failure rather than a false connection', async () => {
    const f = fixture();
    const started = f.start();
    f.child.emit('exit', 1);
    await assert.rejects(started, /workerExited/);
    await f.transport.stop();
});

test('shutdown still persists a final token rotation before worker exits', async () => {
    const f = fixture();
    const started = f.start();
    f.child.emit('message', { type: 'ready' });
    await started;
    f.child.emit('message', { type: 'token', id: 2, token: 'final-synthetic-token' });
    await f.transport.stop();
    assert.equal(f.child.sent.some(x => x.type === 'tokenSaved' && x.id === 2), true);
    assert.equal(f.events.includes('failure'), false);
});

test('real child-process handshake forwards a precise event ID after token persistence and discovery', async () => {
    const calls = [];
    let received;
    const notification = new Promise(resolve => { received = resolve; });
    const transport = new OriginalTransport({
        async saveToken(token) { assert.equal(token, 'fixture-rotated-token'); calls.push('stored'); },
        async devices(devices) { assert.equal(devices[0].id, 'doorbell_1'); calls.push('discovered'); },
        async ready() { calls.push('ready'); },
        async notification(message) { if (message.kind === 'ding') received(message); },
        async failure() { assert.fail('fixture runtime failed'); },
    }, { workerFile: path.join(__dirname, 'fixtures/original-runtime.cjs') });
    try {
        await transport.start({ refreshToken: 'synthetic-token', systemId: 'synthetic-system' });
        const event = await notification;
        assert.deepEqual(calls, ['stored', 'discovered', 'ready']);
        assert.equal(event.eventId, '9007199254740993001');
    } finally { await transport.stop(); }
});

test('a pending snapshot never blocks live events and shutdown resolves outstanding requests', async () => {
    let press;
    const received = new Promise(resolve => { press = resolve; });
    const f = fixture({ notification: async message => press(message.eventId) });
    const started = f.start(); f.child.emit('message', { type: 'ready' }); await started;
    const pending = f.transport.requestSnapshot('doorbell_1');
    let pictureFinished = false;
    pending.then(() => { pictureFinished = true; });
    f.child.emit('message', { type: 'notification', kind: 'ding', eventId: 'live-during-image' });
    assert.equal(await received, 'live-during-image');
    assert.equal(pictureFinished, false);
    await f.transport.stop();
    assert.deepEqual(await pending, { status: 'stopped' });
});

test('snapshot reply IDs resolve only their matching pending operation', async () => {
    const f = fixture();
    const started = f.start(); f.child.emit('message', { type: 'ready' }); await started;
    const first = f.transport.requestSnapshot('doorbell_1');
    const second = f.transport.requestSnapshot('camera_2');
    assert.deepEqual(await f.transport.requestSnapshot('camera_3'), { status: 'busy' });
    f.child.emit('message', { type: 'snapshotResult', requestId: 2, result: { status: 'blocked' } });
    assert.deepEqual(await second, { status: 'blocked' });
    f.child.emit('message', { type: 'snapshotResult', requestId: 1, result: { status: 'offline' } });
    assert.deepEqual(await first, { status: 'offline' });
    await f.transport.stop();
});
