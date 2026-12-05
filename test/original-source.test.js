'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '../vendor/ring-mqtt');

test('vendored reception and device code match the pinned original Git blobs', async () => {
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'PROVENANCE.json'), 'utf8'));
    assert.equal(manifest.commit, 'd28fdbd56a850d57cce2fdf43a438033e78f1e6b');
    for (const file of manifest.files) {
        const mapped = { 'lib/config.js': 'lib/upstream-config.js', 'lib/go2rtc.js': 'lib/upstream-go2rtc.js' };
        const target = mapped[file.path] || file.path;
        let content = await fs.readFile(path.join(root, target));
        if (file.path === 'devices/camera.js') content = Buffer.from(content.toString()
            .replace("import pathToFfmpeg from '../platform/no-video.js'", "import pathToFfmpeg from 'ffmpeg-for-homebridge'")
            .replace("import { Worker } from '../platform/no-video.js'", "import { Worker } from 'worker_threads'"));
        const hash = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
        assert.equal(hash, file.sha, file.path);
    }
});

test('original camera processing produces the same immediate ding state without MQTT transport', async () => {
    const { default: Camera } = await import('../vendor/ring-mqtt/devices/camera.js');
    const states = [];
    const camera = {
        data: { ding: { duration: 0, active_ding: false }, snapshot: { ding: false } },
        debug() {}, publishDingState(kind) { states.push([kind, this.data[kind].active_ding]); },
    };
    await Camera.prototype.processNotification.call(camera, {
        android_config: { category: 'com.ring.pn.live-event.ding' },
        data: { event: { eventito: { timestamp: Date.now() - 10000 }, ding: { id: '9007199254740993001', created_at: 'synthetic-time' } } },
    });
    assert.deepEqual(states, [['ding', true], ['ding', false]]);
    assert.equal(camera.data.ding.last_ding_time, 'synthetic-time');
});

test('unknown notifications do not become doorbell events in original processing', async () => {
    const { default: Camera } = await import('../vendor/ring-mqtt/devices/camera.js');
    const camera = { debug() {}, publishDingState() { assert.fail('unknown event must not ring'); } };
    await Camera.prototype.processNotification.call(camera, { android_config: { category: 'unknown' } });
});
