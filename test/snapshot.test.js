'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { capture, SnapshotController, MAX_IMAGE_BYTES } = require('../lib/snapshot');
const image = () => Buffer.from([255, 216, 255, 219, 255, 217]);
function fixture(request) {
    const states = new Map(), files = new Map();
    const adapter = {
        namespace: 'ring-live.0',
        async setStateAsync(id, value) { states.set(id, value); },
        async getStateAsync(id) { return { val: states.get(id) }; },
        async setForeignObjectNotExistsAsync() {},
        async writeFileAsync(namespace, file, data) { files.set(`${namespace}/${file}`, data); },
    };
    return { states, files, adapter, controller: new SnapshotController(adapter, request) };
}

test('capture returns only bounded image data and the actual Ring timestamp', async () => {
    const buffer = image();
    const result = await capture({ getSnapshot: async () => buffer, lastSnapshotTimestamp: 1700000000000 });
    assert.deepEqual(Buffer.from(result.image, 'base64'), buffer);
    assert.equal(result.capturedAt, 1700000000000);
    assert.equal((await capture({ getSnapshot: async () => Buffer.from('private failure details') })).status, 'invalidImage');
    assert.equal((await capture({ getSnapshot: async () => Buffer.alloc(MAX_IMAGE_BYTES + 1) })).status, 'invalidImage');
});

test('blocked/offline/failed requests do not create misleading image results or disclose errors', async () => {
    for (const flags of [{ snapshotsAreBlocked: true }, { isOffline: true }]) {
        const result = await capture({ ...flags, getSnapshot: () => assert.fail('Unexpected Ring request') });
        assert.equal(['blocked', 'offline'].includes(result.status), true);
        assert.equal(Object.hasOwn(result, 'image'), false);
    }
    assert.deepEqual(await capture({ getSnapshot: async () => { throw Error('private token'); } }), { status: 'failed' });
    assert.deepEqual(await capture(null), { status: 'unavailable' });
});

test('double click joins one request, two slots preserve the referenced image on write failure', async () => {
    let resolve, requests = 0;
    const f = fixture(() => { requests++; return new Promise(done => { resolve = done; }); });
    const first = f.controller.trigger('doorbell_1');
    assert.equal(f.controller.trigger('doorbell_1'), first);
    await new Promise(done => setImmediate(done));
    resolve({ status: 'ready', image: image().toString('base64'), capturedAt: 1700000000000 });
    await first;
    assert.equal(requests, 1);
    assert.equal(f.states.get('doorbell_1.Snapshot.file'), 'ring-live.0/snapshots/doorbell_1_a.jpg');
    const url = f.states.get('doorbell_1.Snapshot.url');
    assert.match(url, /^\/files\/ring-live\.0\/snapshots\/doorbell_1_a.jpg\?/);
    f.controller.request = async () => ({ status: 'ready', image: image().toString('base64'), capturedAt: 1700000001000 });
    f.adapter.writeFileAsync = async () => { throw Error('write failure'); };
    await f.controller.trigger('doorbell_1');
    assert.equal(f.states.get('doorbell_1.Snapshot.url'), url);
    assert.equal(f.states.get('doorbell_1.Snapshot.status'), 'failed');
    assert.equal(f.files.size, 1);
});

test('shutdown discards a late image and unsafe IDs cannot write files', async () => {
    let resolve;
    const f = fixture(() => new Promise(done => { resolve = done; }));
    await f.controller.trigger('../escape');
    assert.equal(f.states.size, 0);
    const pending = f.controller.trigger('camera_2');
    await new Promise(done => setImmediate(done));
    const stopping = f.controller.stop();
    resolve({ status: 'ready', image: image().toString('base64') });
    await pending; await stopping;
    assert.equal(f.files.size, 0);
    assert.equal(f.states.has('camera_2.Snapshot.url'), false);
});

test('snapshot response validation rejects oversized and malformed IPC payloads without changing the last image', async () => {
    const f = fixture(async () => ({ status: 'ready', image: 'data:image/jpeg;base64,private' }));
    f.states.set('camera_2.Snapshot.url', 'previous');
    await f.controller.trigger('camera_2');
    assert.equal(f.files.size, 0);
    assert.equal(f.states.get('camera_2.Snapshot.url'), 'previous');
    assert.equal(f.states.get('camera_2.Snapshot.status'), 'failed');
});

test('live-image request is forwarded and malformed JPEG cannot replace the last valid image', async () => {
    let quality;
    const f = fixture(async (id, value) => { quality = value; return { status: 'ready', image: image().toString('base64') }; });
    f.states.set('camera_2.Snapshot.url', 'previous');
    await f.controller.trigger('camera_2', 'hd');
    assert.equal(quality, 'hd'); assert.equal(f.files.size, 0);
    assert.equal(f.states.get('camera_2.Snapshot.url'), 'previous');
    assert.equal(f.states.get('camera_2.Snapshot.status'), 'invalidImage');
});


test('valid 512-pixel live image is saved in native resolution without a minimum size filter', async () => {
    const buffer = Buffer.from([255,216,255,192,0,11,8,2,0,2,0,1,1,17,0,255,217]);
    const f = fixture(async () => ({ status: 'ready', image: buffer.toString('base64'), quality: 'hd', capturedAt: null }));
    await f.controller.trigger('camera_2', 'hd');
    assert.equal(f.files.size, 1);
    assert.equal(f.states.get('camera_2.Snapshot.status'), 'ready');
    assert.equal(f.states.get('camera_2.Snapshot.width'), 512);
    assert.equal(f.states.get('camera_2.Snapshot.height'), 512);
});
