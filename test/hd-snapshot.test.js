'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { HdCapture, dimensions } = require('../lib/hd-snapshot');
function image(width = 1920, height = 1080) {
    const b = Buffer.from([255,216,255,192,0,11,8,0,0,0,0,1,1,17,0,255,217]);
    b.writeUInt16BE(height, 7); b.writeUInt16BE(width, 9); return b;
}
function camera(buffer = image()) {
    let ended, stops = 0, options;
    return { async startLiveCall() { return {
        onCallEnded: { subscribe(fn) { ended = fn; return { unsubscribe() { ended = null; } }; } },
        async startTranscoding(value) { options = value; value.stdoutCallback(buffer.subarray(0, 9)); value.stdoutCallback(buffer.subarray(9)); ended(); },
        stop() { stops++; },
    }; }, get stops() { return stops; }, get options() { return options; } };
}
test('HD extracts one native frame without scaling or audio and always stops the live call', async () => {
    const source = camera(), hd = new HdCapture({ prepare: async () => true });
    const result = await hd.capture(source);
    assert.equal(result.quality, 'hd'); assert.equal(result.status, 'ready');
    assert.deepEqual(dimensions(Buffer.from(result.image, 'base64')), { width: 1920, height: 1080 });
    assert.equal(result.capturedAt, null); assert.equal(source.stops, 1);
    assert.deepEqual(source.options.video, ['-vcodec', 'mjpeg']);
    assert.deepEqual(source.options.audio, ['-an']);
    assert.equal(source.options.output.includes('1'), true);
    assert.equal(JSON.stringify(source.options).includes('scale'), false);
});
test('missing FFmpeg, disabled live view and corrupt JPEG fail; valid native resolutions are accepted', async () => {
    const absent = new HdCapture({ prepare: async () => false });
    assert.deepEqual(await absent.capture(camera()), { status: 'ffmpegMissing' });
    const hd = new HdCapture({ prepare: async () => true });
    assert.equal((await hd.capture({ ...camera(), data: { settings: { live_view_disabled: true } } })).status, 'blocked');
    const small = await hd.capture(camera(image(512, 512)));
    assert.equal(small.status, 'ready'); assert.equal(small.width, 512); assert.equal(small.height, 512);
    assert.equal((await hd.capture(camera(Buffer.from('not an image')))).status, 'invalidImage');
    assert.equal(dimensions(Buffer.from([255,216,255,192,0,1])), null);
    assert.equal(dimensions(image(1536,1536)).width, 1536);
});
test('HD timeout closes a late session; concurrent HD requests and shutdown are bounded', async () => {
    let resolve, stops = 0;
    const hd = new HdCapture({ prepare: async () => true, timeout: 15 });
    const pending = hd.capture({ startLiveCall: () => new Promise(done => { resolve = done; }) });
    assert.equal((await hd.capture(camera())).status, 'busy');
    assert.equal((await pending).status, 'timeout');
    resolve({ stop() { stops++; } }); await new Promise(done => setImmediate(done));
    assert.equal(stops, 1);
    const active = hd.capture({ startLiveCall: () => new Promise(() => {}) });
    hd.stop(); assert.equal((await active).status, 'stopped');
    assert.equal((await hd.capture(camera())).status, 'stopped');
});
test('transcoding failures are contained and the session is closed', async () => {
    let stops = 0;
    const hd = new HdCapture({ prepare: async () => true });
    const result = await hd.capture({ startLiveCall: async () => ({
        onCallEnded: { subscribe() { return { unsubscribe() {} }; } },
        startTranscoding: async () => { throw Error('private token'); }, stop() { stops++; },
    }) });
    assert.deepEqual(result, { status: 'failed' }); assert.equal(stops, 1);
});

test('installed FFmpeg produces a real native-size JPEG with the selected encoder arguments', async t => {
    const { createRequire } = require('node:module');
    const { pathToFileURL } = require('node:url');
    const req = createRequire(require.resolve('@tsightler/ring-client-api'));
    const { defaultFfmpegPath } = await import(pathToFileURL(req.resolve('@homebridge/camera-utils')).href);
    let output;
    try {
        output = await new Promise((resolve, reject) => require('node:child_process').execFile(defaultFfmpegPath,
            ['-hide_banner', '-f', 'lavfi', '-i', 'color=c=blue:s=1280x720', '-vcodec', 'mjpeg', '-an', '-f', 'image2pipe', '-q:v', '3', '-frames:v', '1', 'pipe:1'],
            { encoding: 'buffer', timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => error ? reject(error) : resolve(stdout)));
    } catch (error) { if (error.code === 'ENOENT') { t.skip('FFmpeg not installed in this test environment'); return; } throw error; }
    const result = await new HdCapture({ prepare: async () => true }).capture(camera(output));
    assert.equal(result.status, 'ready');
    assert.equal(result.width, 1280); assert.equal(result.height, 720);
});
