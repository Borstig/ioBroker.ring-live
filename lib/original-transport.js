'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { MAX_VIDEO_BYTES, mp4Info, durationValue } = require('./video-capture');
const { safeVideoReport } = require('./video-packets');
const { fork } = require('node:child_process');

class OriginalTransport {
    constructor(sink, options = {}) {
        this.sink = sink;
        this.fork = options.fork || fork;
        this.workerFile = options.workerFile || path.join(__dirname, 'original-worker.cjs');
        this.queue = Promise.resolve();
        this.stopping = false;
        this.failed = false;
        this.snapshots = new Map();
        this.videos = new Map();
        this.liveRequests = new Map();
        this.nextSnapshot = 0;
    }

    start(session) {
        this.startup = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
        this.child = this.fork(this.workerFile, [], {
            cwd: path.join(__dirname, '../vendor/ring-mqtt'),
            env: { ...process.env, DEBUG: '' },
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        });
        this.exited = new Promise(resolve => this.child.once('exit', (code, signal) => {
            clearTimeout(this.timer);
            resolve();
            if (!this.stopping) this.fail('workerExited');
        }));
        this.child.on('error', () => this.fail('workerError'));
        this.child.on('message', message => {
            this.queue = this.queue.then(() => this.dispatch(message)).catch(() => this.fail('processingFailed'));
        });
        this.timer = setTimeout(() => this.fail('startupTimeout'), 120000);
        this.child.send({ type: 'start', refreshToken: session.refreshToken, systemId: session.systemId });
        return this.startup;
    }

    async dispatch(message) {
        if (this.failed) return;
        switch (message?.type) {
            case 'token':
                await this.sink.saveToken(message.token);
                if (this.child.connected) this.child.send({ type: 'tokenSaved', id: message.id });
                break;
            case 'devices': await this.sink.devices(message.devices); break;
            case 'deviceInfo': await this.sink.deviceInfo?.(message.id, message.info); break;
            case 'liveResult': {
                const pending=this.liveRequests.get(message.requestId);
                if(pending){clearTimeout(pending.timer);this.liveRequests.delete(message.requestId);pending.resolve(message.result);}
                break;
            }
            case 'videoResult': {
                const pending = this.videos.get(message.requestId);
                if (pending) { clearTimeout(pending.timer); this.videos.delete(message.requestId); pending.resolve(message.result); }
                break;
            }
            case 'snapshotResult': {
                const pending = this.snapshots.get(message.requestId);
                if (pending) {
                    clearTimeout(pending.timer);
                    this.snapshots.delete(message.requestId);
                    pending.resolve(message.result);
                }
                break;
            }
            case 'raw': await this.sink.raw(); break;
            case 'notification': await this.sink.notification(message); break;
            case 'diagnostic': await this.sink.diagnostic(message.signal); break;
            case 'registration': await this.sink.registration?.(message.report); break;
            case 'ready':
                clearTimeout(this.timer);
                await this.sink.ready();
                this.resolve();
                break;
            case 'failure': this.fail('originalRuntimeFailed'); break;
        }
    }

    fail(code) {
        if (this.failed || this.stopping) return;
        this.failed = true;
        clearTimeout(this.timer);
        this.finishLive();
        this.finishSnapshots('unavailable');
        this.finishVideos('unavailable');
        this.reject?.(new Error(code));
        Promise.resolve().then(() => this.sink.failure(code)).catch(() => {});
        this.child?.kill('SIGKILL');
    }

    async stop() {
        this.stopping = true;
        this.finishLive();
        this.finishSnapshots('stopped');
        this.finishVideos('stopped');
        clearTimeout(this.timer);
        this.reject?.(new Error('stopped'));
        if (this.child?.connected) this.child.send({ type: 'stop' });
        const kill = setTimeout(() => this.child?.kill('SIGKILL'), 4000);
        try { await this.exited; await this.queue; }
        finally { clearTimeout(kill); }
    }

    requestSnapshot(id, quality = 'standard') {
        if (this.failed || this.stopping || !this.child?.connected) return Promise.resolve({ status: 'unavailable' });
        if (this.snapshots.size >= 2) return Promise.resolve({ status: 'busy' });
        const requestId = ++this.nextSnapshot;
        return new Promise(resolve => {
            const timer = setTimeout(() => {
                this.snapshots.delete(requestId);
                resolve({ status: 'timeout' });
            }, 25000);
            this.snapshots.set(requestId, { resolve, timer });
            try { this.child.send({ type: 'snapshot', requestId, id, quality: quality === 'hd' ? 'hd' : 'standard' }); }
            catch { clearTimeout(timer); this.snapshots.delete(requestId); resolve({ status: 'unavailable' }); }
        });
    }

    async requestVideo(id, seconds) {
        if (this.failed || this.stopping || !this.child?.connected) return { status: 'unavailable' };
        if (this.videos.size) return { status: 'busy' };
        // Reserve before allocating files, so concurrent requests cannot bypass the cap.
        const requestId = ++this.nextSnapshot, pending = {};
        this.videos.set(requestId, pending);
        let directory;
        try {
            directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-video-'));
            if (this.failed || this.stopping || !this.child?.connected) return { status: 'stopped' };
            const file = path.join(directory, 'clip.mp4');
            await fs.writeFile(file, '', { flag: 'wx', mode: 0o600 });
            if (this.failed || this.stopping || !this.child?.connected) return { status: 'stopped' };
            const result = await new Promise(resolve => {
                pending.resolve = resolve;
                pending.timer = setTimeout(() => {
                    if (this.child?.connected) this.child.send({ type: 'cancelVideo' });
                    resolve({ status: 'timeout' });
                }, durationValue(seconds) * 1000 + 30000);
                try { this.child.send({ type: 'video', id, requestId, file, seconds: durationValue(seconds) }); }
                catch { resolve({ status: 'unavailable' }); }
            });
            if (result?.status !== 'ready' || this.stopping || this.failed) return { status: this.stopping ? 'stopped' : result?.status || 'failed', diagnostics: safeVideoReport(result?.diagnostics) };
            const stat = await fs.lstat(file);
            if (!stat.isFile() || stat.size < 24 || stat.size > MAX_VIDEO_BYTES) return { status: 'invalidVideo' };
            const buffer = await fs.readFile(file), info = mp4Info(buffer);
            return info ? { status: 'ready', buffer, ...info, diagnostics: safeVideoReport(result?.diagnostics) } : { status: 'invalidVideo' };
        } catch { return { status: 'failed' }; }
        finally {
            clearTimeout(pending.timer); this.videos.delete(requestId);
            if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
        }
    }
    requestLive(action, data) {
        if(this.failed||this.stopping||!this.child?.connected)return Promise.resolve({status:'unavailable'});
        if(this.liveRequests.size>=4)return Promise.resolve({status:'busy'});
        const requestId=++this.nextSnapshot;
        return new Promise(resolve=>{
            const timer=setTimeout(()=>{this.liveRequests.delete(requestId);resolve({status:'timeout'});},22000);
            this.liveRequests.set(requestId,{timer,resolve});
            try{this.child.send({type:'live',requestId,action,...data});}
            catch{clearTimeout(timer);this.liveRequests.delete(requestId);resolve({status:'unavailable'});}
        });
    }
    finishLive(){for(const p of this.liveRequests.values()){clearTimeout(p.timer);p.resolve({status:'stopped'});}this.liveRequests.clear();}
    finishVideos(status) {
        for (const pending of this.videos.values()) { clearTimeout(pending.timer); pending.resolve?.({ status }); }
        this.videos.clear();
    }
    finishSnapshots(status) {
        for (const pending of this.snapshots.values()) { clearTimeout(pending.timer); pending.resolve({ status }); }
        this.snapshots.clear();
    }
}
module.exports = { OriginalTransport };
