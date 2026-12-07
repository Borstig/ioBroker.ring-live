'use strict';
// Operates only on the decrypted, local RTP feed of a single video capture.
// No Ring credentials, SDP or payloads are logged or retained after stop.
const MAX_BYTES = 2 * 1024 * 1024;
function parseRtp(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 13 || buffer[0] >> 6 !== 2) return null;
    let offset = 12 + (buffer[0] & 15) * 4;
    if (offset > buffer.length) return null;
    if (buffer[0] & 16) {
        if (offset + 4 > buffer.length) return null;
        offset += 4 + buffer.readUInt16BE(offset + 2) * 4;
    }
    const padding = buffer[0] & 32 ? buffer.at(-1) : 0;
    const end = buffer.length - padding;
    if ((buffer[0] & 32 && !padding) || offset >= end) return null;
    return { buffer, offset, payload: buffer.subarray(offset, end), sequence: buffer.readUInt16BE(2), timestamp: buffer.readUInt32BE(4), ssrc: buffer.readUInt32BE(8), marker: !!(buffer[1] & 128) };
}
function inspectFrame(packets) {
    const parameters = new Map(); let idr = false, fragment = null;
    const nal = payload => {
        const type = payload[0] & 31;
        if (type < 1 || type > 23) return false;
        if (type === 5) idr = true;
        if ([7, 8].includes(type)) {
            if (payload.length > 8192) return false;
            parameters.set(type, Buffer.from(payload));
        }
        return true;
    };
    for (const packet of packets) {
        const p = packet.payload, type = p[0] & 31;
        if (type === 28) {
            if (p.length < 3) return null;
            const start = !!(p[1] & 128), end = !!(p[1] & 64), kind = p[1] & 31;
            if (p[1] & 32 || kind < 1 || kind > 23 || start && end) return null;
            if (start) {
                if (fragment) return null;
                fragment = { kind, chunks: [Buffer.from([(p[0] & 224) | kind])], bytes: 1 };
            } else if (!fragment || fragment.kind !== kind) return null;
            if ([7, 8].includes(kind)) {
                fragment.bytes += p.length - 2;
                if (fragment.bytes > 8192) return null;
                fragment.chunks.push(p.subarray(2));
            }
            if (end) {
                if (kind === 5) idr = true;
                if ([7, 8].includes(kind) && !nal(Buffer.concat(fragment.chunks))) return null;
                fragment = null;
            }
        } else {
            if (fragment) return null;
            if (type === 24) {
                let at = 1;
                while (at < p.length) {
                    if (at + 2 > p.length) return null;
                    const size = p.readUInt16BE(at); at += 2;
                    if (!size || at + size > p.length || !nal(p.subarray(at, at + size))) return null;
                    at += size;
                }
            } else if (!nal(p)) return null;
        }
    }
    return fragment ? null : { idr, parameters };
}
class VideoStartGate {
    constructor(options = {}) {
        this.now = options.now || Date.now; this.delay = options.reorderMs ?? 750; this.warmup = options.warmupMs ?? 500;
        this.onError = options.onError || (() => {}); this.pending = new Map(); this.seen = new Set(); this.parameters = new Map();
        this.high = null; this.next = null; this.ssrc = null; this.frame = null; this.lastMarker = null;
        this.bytes = 0; this.localSequence = 0; this.synced = false; this.openedOnce = false; this.stopped = false;
        this.audioQueue = []; this.audioBytes = 0;
        this.readyAt = Infinity; this.armedAt = null; this.requests = 0; this.lastRequest = -Infinity; this.cleanup = [];
        this.counts = { gateDuplicates:0, gateLate:0, gateDroppedFrames:0, gateKeyFrames:0, gateResyncs:0, gateStartMs:0 };
    }
    attach(session) {
        const video = session.videoSplitter, audio = session.audioSplitter;
        if (typeof video?.send !== 'function' || typeof audio?.send !== 'function') return false;
        this.session = session;
        const originalVideo = video.send, originalAudio = audio.send, gate = this;
        this.forward = (buffer, args) => {
            if (this.stopped) return;
            // Dedicated local sequence space: duplicate/rejected upstream packets
            // must not look like a 65535-packet loss to FFmpeg's RTP receiver.
            const outgoing = Buffer.from(buffer); outgoing.writeUInt16BE(this.localSequence++ & 65535, 2);
            try { Promise.resolve(originalVideo.call(video, outgoing, ...args)).catch(() => this.onError()); }
            catch { this.onError(); }
        };
        const videoHook = function(buffer, ...args) { gate.packet(buffer, args); return Promise.resolve(); };
        this.flushAudio = since => {
            for (const item of this.audioQueue) if (item.time >= since) {
                try { Promise.resolve(originalAudio.apply(audio, item.args)).catch(() => this.onError()); }
                catch { this.onError(); }
            }
            this.audioQueue = []; this.audioBytes = 0;
        };
        const audioHook = function(...args) {
            if (gate.stopped) return Promise.resolve();
            if (gate.openedOnce) return originalAudio.apply(this, args);
            if (parseRtp(args[0])) {
                gate.audioQueue.push({ args, time:gate.now(), bytes:args[0].length }); gate.audioBytes += args[0].length;
                while (gate.audioQueue.length > 200 || gate.audioBytes > 131072 || gate.audioQueue[0]?.time < gate.now() - 2000) gate.audioBytes -= gate.audioQueue.shift().bytes;
            }
            return Promise.resolve();
        };
        video.send = videoHook; audio.send = audioHook;
        this.cleanup.push(() => { if (video.send === videoHook) video.send = originalVideo; if (audio.send === audioHook) audio.send = originalAudio; });
        // Some cameras carry parameter sets only in SDP. Keep only the two
        // bounded H.264 NALs, never the description or its other private fields.
        if (session.connection?.onCallAnswered?.subscribe) {
            const subscription = session.connection.onCallAnswered.subscribe(sdp => {
                if (typeof sdp !== 'string' || sdp.length > 65536 || this.stopped) return;
                const match = /sprop-parameter-sets=([A-Za-z0-9+/=]+),([A-Za-z0-9+/=]+)/.exec(sdp);
                if (match) for (const value of match.slice(1)) {
                    if (value.length > 11000) continue;
                    const nal = Buffer.from(value, 'base64'), type = nal[0] & 31;
                    if (nal.length && nal.length <= 8192 && [7, 8].includes(type)) this.parameters.set(type, nal);
                }
            });
            this.cleanup.push(() => subscription.unsubscribe());
        }
        return true;
    }
    arm() { this.armedAt = this.now(); this.readyAt = this.armedAt + this.warmup; }
    requestKeyFrame() {
        if (this.stopped || this.now() < this.readyAt || this.requests >= 4 || this.now() - this.lastRequest < 1000) return;
        this.requests++; this.lastRequest = this.now();
        try { this.session?.requestKeyFrame?.(); } catch {}
    }
    reset() {
        clearTimeout(this.timer); this.timer = null; this.pending.clear(); this.seen.clear(); this.bytes = 0;
        this.high = null; this.next = null; this.frame = null; this.lastMarker = null; this.synced = false;
        this.counts.gateResyncs++;
    }
    packet(buffer, args) {
        if (this.stopped) return;
        const packet = parseRtp(buffer); if (!packet) return;
        if (this.ssrc !== null && this.ssrc !== packet.ssrc) { this.reset(); this.parameters.clear(); }
        this.ssrc = packet.ssrc;
        let sequence = packet.sequence;
        if (this.high !== null) {
            let delta = (sequence - (this.high & 65535) + 65536) % 65536;
            if (delta > 32767) delta -= 65536;
            sequence = this.high + delta;
        }
        if (this.seen.has(sequence)) { this.counts.gateDuplicates++; return; }
        if (this.next !== null && sequence < this.next) { this.counts.gateLate++; return; }
        if (this.pending.size >= 2048 || this.bytes + buffer.length > MAX_BYTES) { this.reset(); sequence = packet.sequence; }
        this.seen.add(sequence);
        if (this.high === null || sequence > this.high) this.high = sequence;
        if (this.seen.size > 8192) for (const n of this.seen) if (n < this.high - 4096) this.seen.delete(n);
        if (this.next === null) this.next = sequence;
        this.pending.set(sequence, { ...packet, sequence, args, receivedAt:this.now() }); this.bytes += buffer.length;
        this.drain();
    }
    drain() {
        while (this.pending.has(this.next)) {
            const packet = this.pending.get(this.next); this.pending.delete(this.next++); this.bytes -= packet.buffer.length;
            this.framePacket(packet);
        }
        if (this.timer && this.waitingFor !== this.next) { clearTimeout(this.timer); this.timer = null; }
        if (this.pending.size && !this.stopped && !this.timer) {
            this.waitingFor = this.next;
            this.timer = setTimeout(() => {
                this.timer = null;
                if (this.stopped) return;
                this.next = Math.min(...this.pending.keys()); this.drain();
            }, this.delay);
        }
    }
    framePacket(packet) {
        if (this.frame && (this.frame.timestamp !== packet.timestamp || this.frame.last + 1 !== packet.sequence)) {
            this.counts.gateDroppedFrames++; this.synced = false; this.frame = null; this.lastMarker = null; this.requestKeyFrame();
        }
        if (!this.frame) this.frame = { timestamp:packet.timestamp, receivedAt:packet.receivedAt, packets:[], bytes:0, last:packet.sequence - 1, startKnown:this.lastMarker !== null && this.lastMarker + 1 === packet.sequence };
        const frame = this.frame; frame.receivedAt = Math.min(frame.receivedAt, packet.receivedAt); frame.last = packet.sequence; frame.bytes += packet.buffer.length;
        if (frame.bytes > MAX_BYTES) { this.reset(); return; }
        frame.packets.push(packet);
        if (!packet.marker) return;
        this.frame = null; this.lastMarker = packet.sequence;
        const info = inspectFrame(frame.packets);
        if (info) for (const [type, nal] of info.parameters) this.parameters.set(type, nal);
        if (!info || !frame.startKnown || this.now() < this.readyAt || (!this.synced && (!info.idr || !this.parameters.has(7) || !this.parameters.has(8)))) {
            this.counts.gateDroppedFrames++; this.synced = false; this.requestKeyFrame(); return;
        }
        const firstOpening = !this.openedOnce;
        if (!this.synced) {
            const first = frame.packets[0];
            for (const type of [7, 8]) if (!info.parameters.has(type)) {
                const header = Buffer.from(first.buffer.subarray(0, first.offset)); header[0] &= ~32; header[1] &= ~128;
                this.forward(Buffer.concat([header, this.parameters.get(type)]), first.args);
            }
            this.synced = true; this.counts.gateKeyFrames++;
            if (!this.openedOnce) this.counts.gateStartMs = Math.max(0, this.now() - this.armedAt);
            this.openedOnce = true;
        }
        for (const p of frame.packets) this.forward(p.buffer, p.args);
        if (firstOpening) this.flushAudio(frame.receivedAt);
    }
    report() { return { ...this.counts }; }
    stop() { this.stopped = true; clearTimeout(this.timer); for (const cleanup of this.cleanup.splice(0).reverse()) cleanup(); this.pending.clear(); this.seen.clear(); this.parameters.clear(); this.frame = null; this.bytes = 0; this.audioQueue = []; this.audioBytes = 0; this.session = null; this.forward = null; this.flushAudio = null; }
}
module.exports = { VideoStartGate, parseRtp, inspectFrame };
