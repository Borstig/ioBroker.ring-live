'use strict';
const { prepareFfmpeg } = require('./hd-snapshot');
const { VideoPackets } = require('./video-packets');
const { VideoStartGate } = require('./video-start-gate');
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const durationValue = value => Number.isInteger(value) && value >= 5 && value <= 30 ? value : 10;
// Read only bounded ISO-BMFF metadata; no external parser or executable is needed.
function mp4Info(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 24 || buffer.length > MAX_VIDEO_BYTES || buffer.toString('ascii', 4, 8) !== 'ftyp') return null;
    let video = false, audio = false, media = false, duration = null, boxes = 0;
    function walk(start, end, depth = 0) {
        if (depth > 8) throw Error();
        for (let at = start; at < end;) {
            if (++boxes > 10000 || at + 8 > end) throw Error();
            let size = buffer.readUInt32BE(at), header = 8;
            const type = buffer.toString('ascii', at + 4, at + 8);
            if (size === 1) { if (at + 16 > end) throw Error(); const big = buffer.readBigUInt64BE(at + 8); if (big > BigInt(end - at)) throw Error(); size = Number(big); header = 16; }
            if (size === 0) size = end - at;
            if (size < header || at + size > end) throw Error();
            const body = at + header, finish = at + size;
            if (type === 'mdat' && size > header) media = true;
            if (type === 'hdlr' && body + 12 <= finish) { const kind = buffer.toString('ascii', body + 8, body + 12); video ||= kind === 'vide'; audio ||= kind === 'soun'; }
            if (type === 'mvhd') {
                const version = buffer[body], offset = version === 1 ? 20 : 12;
                if ([0, 1].includes(version) && body + offset + (version === 1 ? 12 : 8) <= finish) {
                    const scale = buffer.readUInt32BE(body + offset);
                    const ticks = version === 1 ? Number(buffer.readBigUInt64BE(body + offset + 4)) : buffer.readUInt32BE(body + offset + 4);
                    if (scale > 0 && ticks > 0 && Number.isSafeInteger(ticks)) duration = ticks / scale;
                }
            }
            if (['moov', 'trak', 'mdia'].includes(type)) walk(body, finish, depth + 1);
            at = finish;
        }
    }
    try { walk(0, buffer.length); } catch { return null; }
    return video && media && duration > 0 && duration <= 65 ? { hasAudio: audio, duration } : null;
}
class VideoCapture {
    constructor(options = {}) { this.prepare = options.prepare || prepareFfmpeg; this.extraTimeout = options.extraTimeout ?? 20000; this.startGate = options.startGate !== false; this.active = null; this.stopped = false; }
    async capture(camera, file, seconds) {
        if (this.stopped) return { status: 'stopped' };
        if (this.active) return { status: 'busy' };
        if (!camera || typeof camera.startLiveCall !== 'function') return { status: 'unsupported' };
        if (camera.isOffline) return { status: 'offline' };
        if (camera.data?.settings?.live_view_disabled === true) return { status: 'blocked' };
        const duration = durationValue(seconds); let session, subscription, gate, settled = false, finish;
        const keyFrameTimers = [];
        const diagnostics = new VideoPackets();
        const result = new Promise(resolve => { finish = status => { if (!settled) { settled = true; resolve(status); } }; });
        this.active = () => finish({ status: 'stopped' });
        const timer = setTimeout(() => finish({ status: 'timeout' }), duration * 1000 + this.extraTimeout);
        void (async () => {
            if (!await this.prepare()) { finish({ status: 'ffmpegMissing' }); return; }
            if (settled) return;
            session = await camera.startLiveCall();
            if (settled) { session.stop(); return; }
            await diagnostics.attach(session, file);
            if (settled) return;
            if (this.startGate) {
                gate = new VideoStartGate({ onError: () => finish({ status: 'failed' }) });
                if (!gate.attach(session)) { finish({ status: 'unsupported' }); return; }
            }
            subscription = session.onCallEnded.subscribe(() => finish({ status: gate && !gate.openedOnce ? 'invalidVideo' : 'ready' }));
            await session.startTranscoding({
                input: ['-fflags', '+genpts+discardcorrupt', '-err_detect:v', 'explode', '-ec:v', '0', '-reorder_queue_size', '2048', '-max_delay', '1000000', '-buffer_size', '4194304'],
                video: ['-vf', 'setpts=PTS-STARTPTS,fps=15', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-crf', '23', '-maxrate', '3M', '-bufsize', '6M', '-fps_mode', 'cfr'],
                audio: ['-acodec', 'aac', '-b:a', '96k', '-af', 'aresample=async=1:first_pts=0'],
                output: ['-t', String(duration), '-fs', String(MAX_VIDEO_BYTES - 65536), '-movflags', '+faststart', '-y', file] });
            if (!settled) gate?.arm();
            // The first key frame can arrive before FFmpeg has bound its RTP ports.
            // Two bounded retries let the decoder recover promptly after startup.
            if (!settled && typeof session.requestKeyFrame === 'function') {
                for (const delay of [750, 2000]) keyFrameTimers.push(setTimeout(() => {
                    if (!settled) { try { session.requestKeyFrame(); } catch {} }
                }, delay));
            }
        })().catch(() => finish({ status: 'failed' }));
        try { const outcome = await result; return { ...outcome, diagnostics: { ...diagnostics.report(), ...gate?.report() } }; }
        finally { clearTimeout(timer); for (const pending of keyFrameTimers) clearTimeout(pending); subscription?.unsubscribe(); gate?.stop(); diagnostics.stop(); try { session?.stop(); } catch {} this.active = null; }
    }
    cancel() { this.active?.(); }
    stop() { this.stopped = true; this.cancel(); }
}
module.exports = { VideoCapture, mp4Info, MAX_VIDEO_BYTES, durationValue };
