'use strict';
const { execFile } = require('node:child_process');
const { MAX_IMAGE_BYTES, jpeg } = require('./snapshot');

const { dimensions } = require('./jpeg-dimensions');
async function prepareFfmpeg() {
    // Resolve through the pinned Ring client's own dependency tree.
    const { createRequire } = require('node:module');
    const req = createRequire(require.resolve('@tsightler/ring-client-api'));
    const { pathToFileURL } = require('node:url');
    const { defaultFfmpegPath } = await import(pathToFileURL(req.resolve('@homebridge/camera-utils')).href);
    for (const candidate of [...new Set([defaultFfmpegPath, 'ffmpeg'])]) {
        if (typeof candidate !== 'string' || !candidate) continue;
        const works = await new Promise(resolve => execFile(candidate, ['-version'], { timeout: 3000, maxBuffer: 65536, windowsHide: true }, error => resolve(!error)));
        if (works) {
            const { setFfmpegPath } = await import('@tsightler/ring-client-api/ffmpeg');
            setFfmpegPath(candidate); return true;
        }
    }
    return false;
}
class HdCapture {
    constructor(options = {}) {
        this.prepare = options.prepare || prepareFfmpeg;
        this.timeout = options.timeout || 20000;
        this.active = null; this.stopped = false;
    }
    async capture(camera) {
        if (this.stopped) return { status: 'stopped' };
        if (this.active) return { status: 'busy' };
        if (!camera || typeof camera.startLiveCall !== 'function') return { status: 'unsupported' };
        if (camera.isOffline) return { status: 'offline' };
        if (camera.data?.settings?.live_view_disabled === true) return { status: 'blocked' };
        let session, subscription, timer, complete, settled = false, chunks = [], bytes = 0;
        const result = new Promise(resolve => {
            complete = status => { if (!settled) { settled = true; resolve(status); } };
        });
        this.active = () => complete({ status: 'stopped' });
        timer = setTimeout(() => complete({ status: 'timeout' }), this.timeout);
        void (async () => {
            if (!await this.prepare()) { complete({ status: 'ffmpegMissing' }); return; }
            if (settled) return;
            session = await camera.startLiveCall();
            if (settled) { session.stop(); return; }
            subscription = session.onCallEnded.subscribe(() => {
                if (settled) return;
                const image = Buffer.concat(chunks, bytes), size = dimensions(image);
                if (!size || image.at(-2) !== 0xff || image.at(-1) !== 0xd9) { complete({ status: 'invalidImage' }); return; }
                // A frame from this short live call, without scaling or a recorded video file.
                complete({ status: 'ready', image: image.toString('base64'), capturedAt: null,
                    quality: 'hd', ...size });
            });
            await session.startTranscoding({
                video: ['-vcodec', 'mjpeg'], audio: ['-an'],
                output: ['-f', 'image2pipe', '-q:v', '3', '-frames:v', '1', 'pipe:1'],
                stdoutCallback: chunk => {
                    if (settled) return;
                    if (!Buffer.isBuffer(chunk) || bytes + chunk.length > MAX_IMAGE_BYTES || chunks.length >= 2048) {
                        complete({ status: 'invalidImage' }); return;
                    }
                    chunks.push(chunk); bytes += chunk.length;
                },
            });
        })().catch(() => complete({ status: 'failed' }));
        try { return await result; }
        finally {
            clearTimeout(timer); subscription?.unsubscribe();
            try { session?.stop(); } catch { /* reception remains independent */ }
            chunks = []; this.active = null;
        }
    }
    stop() { this.stopped = true; this.active?.(); }
}
module.exports = { HdCapture, dimensions, prepareFfmpeg };
