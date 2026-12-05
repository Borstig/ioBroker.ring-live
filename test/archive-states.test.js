'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ArchiveStates } = require('../lib/archive-states');
const { EventArchive } = require('../lib/event-archive');
const image = Buffer.from([255,216,255,192,0,11,8,2,0,2,0,1,1,17,0,255,217]);
async function fixture(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-vis-states-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const files = new Map(), states = new Map(), objects = new Map(), warnings = [];
    let now = 1800000000000, requests = 0, writes = 0;
    const adapter = { namespace: 'ring-live.0', log: { warn: value => warnings.push(value) },
        async extendObjectAsync(id, value) { objects.set(id, value); },
        async setStateAsync(id, value, ack) {
            assert.equal(ack, true);
            if (id.endsWith('.url') && value) assert.ok(files.has(value.replace('/files/ring-live.0/', '')), 'publish URL only after file storage');
            states.set(id, value); writes++;
        },
        async setForeignObjectNotExistsAsync() {},
        async readDirAsync() { return [...files.keys()].map(file => ({ file: file.slice(7), isDir: false })); },
        async writeFileAsync(ns, file, buffer) { files.set(file, buffer); },
        async delFileAsync(ns, file) { files.delete(file); },
    };
    let publisher, archive;
    const start = async () => {
        publisher = new ArchiveStates(adapter);
        archive = new EventArchive(adapter, dir, async () => {
            requests++; return { status: 'ready', image: image.toString('base64'), capturedAt: null };
        }, { archiveDingCameras: ['doorbell_1'], archiveMotionCameras: ['doorbell_1', 'camera_2'] }, {
            now: () => now, changed: () => publisher.sync(archive),
        });
        await archive.open();
        await publisher.create('doorbell_1'); await publisher.create('camera_2');
        await publisher.sync(archive);
    };
    await start();
    return { adapter, files, states, objects, warnings, get archive() { return archive; }, get publisher() { return publisher; },
        get now() { return now; }, advance: value => { now += value; }, restart: start,
        requests: () => requests, writes: () => writes };
}
test('VIS pointers publish committed images, keep event kinds separate, and never fetch images on reads', async t => {
    const f = await fixture(t), base = 'doorbell_1.Archive';
    assert.equal(f.states.get(`${base}.latest.url`), ''); assert.equal(f.requests(), 0);
    f.archive.schedule('doorbell_1', 'motion', f.now); await f.archive.queue;
    const motion = f.states.get(`${base}.motion.url`);
    assert.equal(f.states.get(`${base}.latest.url`), motion);
    assert.equal(f.states.get(`${base}.doorbell.url`), '');
    assert.equal(f.states.get(`${base}.latest.capturedAt`), null);
    assert.equal(f.states.get(`${base}.latest.receivedAt`), f.now);
    assert.equal(f.states.get(`${base}.latest.width`), 512);
    f.advance(1000); f.archive.schedule('doorbell_1', 'ding', f.now); await f.archive.queue;
    assert.notEqual(f.states.get(`${base}.latest.url`), motion);
    assert.equal(f.states.get(`${base}.latest.url`), f.states.get(`${base}.doorbell.url`));
    assert.equal(f.states.get(`${base}.motion.url`), motion);
    assert.equal(f.states.get(`${base}.count`), 2);
    assert.equal(f.states.get('camera_2.Archive.latest.available'), false);
    const writes = f.writes(); await f.publisher.sync(f.archive);
    assert.equal(f.writes(), writes); assert.equal(f.requests(), 2);
    for (const [id, object] of f.objects) if (object.type === 'state') assert.equal(object.common.write, false, id);
});
test('deleting latest image falls back, restart restores pointers and expiry clears every stale URL', async t => {
    const f = await fixture(t), base = 'doorbell_1.Archive';
    f.archive.schedule('doorbell_1', 'motion', f.now); await f.archive.queue;
    const motion = f.states.get(`${base}.latest.url`);
    f.advance(1000); f.archive.schedule('doorbell_1', 'ding', f.now); await f.archive.queue;
    const latest = f.archive.view('doorbell_1').entries[0];
    await f.archive.deleteEntry('doorbell_1', latest.key, true);
    assert.equal(f.states.get(`${base}.latest.url`), motion);
    assert.equal(f.states.get(`${base}.doorbell.url`), '');
    assert.equal(f.states.get(`${base}.doorbell.available`), false);
    await f.archive.stop(); await f.restart();
    assert.equal(f.states.get(`${base}.latest.url`), motion);
    assert.equal(f.requests(), 2);
    f.advance(8 * 86400000); f.archive.cleanup(); await f.archive.queue;
    assert.equal(f.files.size, 0); assert.equal(f.states.get(`${base}.count`), 0);
    for (const kind of ['latest', 'doorbell', 'motion']) {
        assert.equal(f.states.get(`${base}.${kind}.url`), '');
        assert.equal(f.states.get(`${base}.${kind}.available`), false);
        assert.equal(f.states.get(`${base}.${kind}.eventAt`), null);
    }
});
test('failed VIS state update cannot discard an image or halt the archive and can be retried', async t => {
    const f = await fixture(t), write = f.adapter.setStateAsync;
    f.adapter.setStateAsync = async (id, ...args) => { if (id.endsWith('.url')) throw Error('private storage diagnostic'); return write(id, ...args); };
    f.archive.schedule('doorbell_1', 'ding', f.now); await f.archive.queue;
    assert.equal(f.archive.available, true); assert.equal(f.files.size, 1);
    assert.equal(f.archive.entries.length, 1); assert.equal(f.warnings.length, 1);
    assert.equal(f.warnings[0].includes('private'), false);
    f.adapter.setStateAsync = write; f.archive.cleanup(); await f.archive.queue;
    assert.match(f.states.get('doorbell_1.Archive.latest.url'), /^\/files\/ring-live\.0\/events\//);
});
