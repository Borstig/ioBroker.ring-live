'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventArchive, FILE, validEntry } = require('../lib/event-archive');
const { safeArchiveUrl } = require('../admin/cameras');
const jpeg = Buffer.from([255, 216, 255, 219, 255, 217]);
async function fixture(t, config = {}, request) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-archive-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const files = new Map(), removed = [], warnings = [];
    const clock = { value: 1800000000000 };
    let calls = 0;
    const adapter = { namespace: 'ring-live.0', log: { warn: text => warnings.push(text) },
        async setForeignObjectNotExistsAsync() {},
        async readDirAsync() { return [...files].filter(([file]) => file.startsWith('events/')).map(([file, data]) => ({ file: file.slice(7), isDir: false, stats: { size: data.length } })); },
        async writeFileAsync(ns, file, buffer) { files.set(file, buffer); },
        async delFileAsync(ns, file) { removed.push(file); files.delete(file); },
    };
    const getImage = async id => { calls++; return request ? request(id) : { status: 'ready', image: jpeg.toString('base64'), capturedAt: clock.value - 20000 }; };
    const make = () => new EventArchive(adapter, dir, getImage, config, { now: () => clock.value });
    const archive = make(); await archive.open();
    return { archive, make, adapter, files, removed, dir, clock, warnings, calls: () => calls };
}
test('default archive is off and independent camera/kind selection and cooldown survive restart', async t => {
    const off = await fixture(t);
    off.archive.schedule('doorbell_1', 'ding', off.clock.value); await off.archive.queue;
    assert.equal(off.calls(), 0);
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'], archiveMotionCameras: ['camera_2'] });
    f.archive.schedule('doorbell_1', 'motion', f.clock.value);
    f.archive.schedule('camera_2', 'ding', f.clock.value);
    f.archive.schedule('doorbell_1', 'ding', f.clock.value);
    f.archive.schedule('camera_2', 'motion', f.clock.value);
    f.archive.schedule('camera_2', 'motion', f.clock.value + 1000);
    await f.archive.queue;
    assert.equal(f.calls(), 2); assert.equal(f.files.size, 2);
    const entries = f.archive.view('doorbell_1').entries;
    assert.equal(entries[0].capturedAt, f.clock.value - 20000);
    assert.equal(entries[0].eventAt, f.clock.value);
    assert.equal((await fs.stat(path.join(f.dir, 'event-archive.json'))).mode & 0o777, 0o600);
    const second = f.make(); await second.open();
    assert.equal(second.view('doorbell_1').total, 1);
    second.schedule('camera_2', 'motion', f.clock.value + 2000); await second.queue;
    assert.equal(f.calls(), 2);
});
test('age and byte limits prune oldest own archive images; unrelated files and manual snapshots survive', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'], archiveRetentionDays: 1, archiveMaxMegabytes: 10 });
    // Two 6 MiB JPEGs exceed the 10 MiB quota.
    const big = Buffer.alloc(6 * 1024 * 1024); jpeg.copy(big);
    f.archive.request = async () => ({ status: 'ready', image: big.toString('base64') });
    f.files.set('snapshots/doorbell_1_a.jpg', jpeg); f.files.set('events/unrelated.jpg', jpeg);
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    const old = f.archive.entries[0].file;
    f.clock.value += 1000;
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.deepEqual(f.removed, [old]); assert.equal(f.archive.entries.length, 1);
    f.clock.value += 86400001; f.archive.cleanup(); await f.archive.queue;
    assert.equal(f.archive.entries.length, 0);
    assert.equal(f.files.has('snapshots/doorbell_1_a.jpg'), true);
    assert.equal(f.files.has('events/unrelated.jpg'), true);
});
test('bounded asynchronous queue does not wait in schedule, and shutdown drops queued and late captures', async t => {
    let resolve;
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] }, () => new Promise(done => { resolve = done; }));
    for (let n = 0; n < 100; n++) f.archive.schedule('doorbell_1', 'ding', f.clock.value);
    assert.equal(f.archive.pending, 4);
    await new Promise(done => setImmediate(done));
    assert.equal(f.calls(), 1);
    const stopping = f.archive.stop();
    resolve({ status: 'ready', image: jpeg.toString('base64') }); await stopping;
    assert.equal(f.files.size, 0); assert.equal(f.archive.pending, 0);
});
test('corrupt index stops archive without deleting files or exposing private failure data', async t => {
    const f = await fixture(t);
    f.files.set('events/unrelated.jpg', jpeg);
    await fs.writeFile(path.join(f.dir, 'event-archive.json'), JSON.stringify({ version: 1, entries: [{ file: '../session.json', token: 'private' }] }));
    const second = f.make(); await second.open();
    assert.equal(second.available, false); assert.deepEqual(f.removed, []);
    assert.equal(JSON.stringify(f.warnings).includes('private'), false);
});
test('restart reconciles crash-orphan image and missing image without touching arbitrary files', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] });
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    const file = f.archive.entries[0].file;
    f.files.delete(file);
    const orphan = `events/camera_2_${f.clock.value}_11111111-2222-3333-4444-555555555555.jpg`;
    f.files.set(orphan, jpeg); f.files.set('events/keep.txt', Buffer.from('keep'));
    const second = f.make(); await second.open();
    assert.equal(second.view('doorbell_1').total, 0);
    assert.deepEqual(f.removed, [orphan]); assert.equal(f.files.has('events/keep.txt'), true);
});
test('blocked capture is recoverable, write failure stops new captures, and image links are namespace-scoped', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] }, async () => ({ status: 'blocked' }));
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.archive.available, true); assert.equal(f.archive.view('doorbell_1').status, 'blocked');
    f.archive.request = async () => ({ status: 'ready', image: jpeg.toString('base64') });
    f.adapter.writeFileAsync = async () => { throw Error('private storage error'); };
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.archive.available, false); assert.equal(f.archive.entries.length, 0);
    assert.equal(JSON.stringify(f.warnings).includes('private storage'), false);
    const url = '/files/ring-live.0/events/doorbell_1_1800000000000_11111111-2222-3333-4444-555555555555.jpg';
    assert.ok(safeArchiveUrl(url, 'ring-live.0', 'doorbell_1', 'http://localhost'));
    for (const bad of [url.replace('ring-live.0', 'ring-live.1'), url.replace('doorbell_1', 'camera_2'), 'https://external.test/a.jpg', url + '/../session.json']) {
        assert.equal(safeArchiveUrl(bad, 'ring-live.0', 'doorbell_1', 'http://localhost'), null);
    }
    assert.equal(FILE.test('snapshots/doorbell_1_a.jpg'), false);
    assert.equal(validEntry({ file: '../session.json' }), false);
});

test('hard count limit, pagination, and failed index commit keep storage bounded', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] });
    for (let n = 0; n < 1000; n++) {
        const eventAt = f.clock.value - 1000 + n;
        const file = `events/doorbell_1_${eventAt}_11111111-2222-3333-4444-555555555555.jpg`;
        f.archive.entries.push({ file, deviceId: 'doorbell_1', eventAt, receivedAt: eventAt, capturedAt: null, kind: 'ding', bytes: jpeg.length });
        f.files.set(file, jpeg);
    }
    const first = f.archive.entries[0].file;
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.archive.entries.length, 1000); assert.equal(f.files.size, 1000);
    assert.deepEqual(f.removed, [first]);
    assert.equal(f.archive.view('doorbell_1', 49).entries.length, 20);
    assert.equal(f.archive.view('doorbell_1', 0).entries[0].eventAt, f.clock.value);
    assert.notEqual(f.archive.view('doorbell_1', 0).entries[0].url, f.archive.view('doorbell_1', 1).entries[0].url);
    // Simulate failure only when committing the just-written image.
    const save = f.archive.save.bind(f.archive); let saves = 0;
    f.archive.save = async () => { if (++saves === 2) throw Error('private disk failure'); return save(); };
    f.clock.value++;
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.archive.available, false);
    assert.equal(f.files.size, 999); assert.equal(f.archive.entries.length, 999);
    assert.equal(JSON.stringify(f.warnings).includes('private disk'), false);
});

test('individual deletion requires confirmation, is camera scoped, survives restart and cannot remove snapshots', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] });
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    const entry = f.archive.view('doorbell_1').entries[0];
    for (const [device, key, confirmed] of [
        ['doorbell_1', entry.key, false], ['camera_2', entry.key, true],
        ['doorbell_1', '../session.json', true], ['doorbell_1', 'snapshots/doorbell_1_a.jpg', true],
    ]) await assert.rejects(f.archive.deleteEntry(device, key, confirmed));
    assert.equal(f.files.size, 1); assert.equal(f.removed.length, 0);
    await f.archive.deleteEntry('doorbell_1', entry.key, true);
    assert.equal(f.files.size, 0); assert.equal(f.archive.view('doorbell_1').total, 0);
    const restarted = f.make(); await restarted.open();
    assert.equal(restarted.view('doorbell_1').total, 0);
    await assert.rejects(restarted.deleteEntry('doorbell_1', entry.key, true));
});

test('failed image deletion preserves metadata and deleting last page clamps pagination', async t => {
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'] });
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    const entry = f.archive.view('doorbell_1').entries[0], remove = f.adapter.delFileAsync;
    f.adapter.delFileAsync = async () => { throw Error('private storage failure'); };
    await assert.rejects(f.archive.deleteEntry('doorbell_1', entry.key, true));
    assert.equal(f.archive.entries.length, 1); assert.equal(f.files.size, 1);
    f.adapter.delFileAsync = remove;
    await f.archive.deleteEntry('doorbell_1', entry.key, true);
    assert.equal(f.archive.view('doorbell_1', 49).page, 0);
});

test('live-image archive requires an encoder and valid JPEG but accepts native resolutions', async t => {
    let quality;
    const f = await fixture(t, { archiveDingCameras: ['doorbell_1'], archiveHdCameras: ['doorbell_1'] }, async (id) => ({ status: 'ffmpegMissing' }));
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.files.size, 0); assert.equal(f.archive.available, true);
    assert.equal(f.archive.view('doorbell_1').status, 'ffmpegMissing');
    f.archive.request = async (id, q) => { quality = q; return { status: 'ready', image: jpeg.toString('base64') }; };
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(quality, 'hd'); assert.equal(f.files.size, 0);
    assert.equal(f.archive.view('doorbell_1').status, 'invalidImage');
    const buffer = Buffer.from([255,216,255,192,0,11,8,2,0,2,0,1,1,17,0,255,217]);
    f.archive.request = async () => ({ status: 'ready', image: buffer.toString('base64'), quality: 'hd' });
    f.archive.schedule('doorbell_1', 'ding', f.clock.value); await f.archive.queue;
    assert.equal(f.files.size, 1);
    const entry = f.archive.view('doorbell_1').entries[0];
    assert.equal(entry.width, 512); assert.equal(entry.height, 512);
    const restarted = f.make(); await restarted.open();
    assert.equal(restarted.view('doorbell_1').entries[0].width, 512);
});
