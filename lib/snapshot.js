'use strict';
const { validId } = require('./device-info');
const { dimensions } = require('./jpeg-dimensions');
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
function jpeg(buffer) {
    return Buffer.isBuffer(buffer) && buffer.length >= 4 && buffer.length <= MAX_IMAGE_BYTES &&
        buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}
const resultCodes = new Set(['busy', 'blocked', 'offline', 'failed', 'invalidImage', 'unavailable', 'timeout', 'stopped', 'ffmpegMissing', 'unsupported', 'lowResolution']);

// Requesting an image is independent from the ordered live-event queue.
async function capture(camera) {
    if (!camera || typeof camera.getSnapshot !== 'function') return { status: 'unavailable' };
    try {
        if (camera.snapshotsAreBlocked) return { status: 'blocked' };
        if (camera.isOffline) return { status: 'offline' };
        const image = await camera.getSnapshot();
        if (!jpeg(image)) return { status: 'invalidImage' };
        const at = Number(camera.lastSnapshotTimestamp);
        return { status: 'ready', quality: 'standard', ...dimensions(image), image: image.toString('base64'),
            capturedAt: Number.isFinite(at) && at > 0 && at <= Date.now() + 60000 ? at : null };
    } catch { return { status: 'failed' }; }
}

class SnapshotController {
    constructor(adapter, request) {
        this.adapter = adapter;
        this.request = request;
        this.pending = new Map();
        this.stopped = false;
    }

    async create(id) {
        const a = this.adapter;
        await a.extendObjectAsync(`${id}.Snapshot`, { type: 'channel', common: { name: 'Snapshot' }, native: {} });
        const states = {
            request: { name: 'Request a snapshot', type: 'boolean', role: 'button', read: false, write: true, def: false },
            status: { name: 'Snapshot request status', type: 'string', role: 'text', read: true, write: false },
            file: { name: 'Last snapshot in ioBroker files', type: 'string', role: 'text', read: true, write: false },
            url: { name: 'Snapshot address relative to ioBroker Admin', type: 'string', role: 'url', read: true, write: false },
            moment: { name: 'Snapshot capture time reported by Ring', type: 'number', role: 'value.time', read: true, write: false },
            quality: { name: 'Snapshot quality (standard or hd)', type: 'string', role: 'text', read: true, write: false },
            width: { name: 'Snapshot width', type: 'number', role: 'value', read: true, write: false },
            height: { name: 'Snapshot height', type: 'number', role: 'value', read: true, write: false },
            receivedAt: { name: 'Snapshot received locally at', type: 'number', role: 'value.time', read: true, write: false },
        };
        for (const [key, common] of Object.entries(states)) {
            await a.extendObjectAsync(`${id}.Snapshot.${key}`, { type: 'state', common, native: {} });
        }
        await a.setStateAsync(`${id}.Snapshot.request`, false, true);
        await a.setStateAsync(`${id}.Snapshot.status`, 'idle', true);
    }

    trigger(id, quality = 'standard') {
        if (this.stopped || !validId(id)) return Promise.resolve();
        // A second click joins the existing request rather than waking the camera again.
        if (this.pending.has(id)) return this.pending.get(id);
        const operation = this.run(id, quality).catch(async () => {
            if (!this.stopped) await this.adapter.setStateAsync(`${id}.Snapshot.status`, 'failed', true).catch(() => {});
        }).finally(() => this.pending.delete(id));
        this.pending.set(id, operation);
        return operation;
    }

    async run(id, quality) {
        const a = this.adapter, prefix = `${id}.Snapshot`;
        await a.setStateAsync(`${prefix}.request`, false, true);
        await a.setStateAsync(`${prefix}.status`, 'requesting', true);
        if (this.stopped) return;
        const result = await this.request(id, quality);
        if (this.stopped) return;
        if (result?.status !== 'ready') {
            await a.setStateAsync(`${prefix}.status`, resultCodes.has(result?.status) ? result.status : 'failed', true);
            return;
        }
        if (typeof result.image !== 'string' || result.image.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(result.image)) throw new Error('Invalid image');
        const buffer = Buffer.from(result.image, 'base64');
        if (!jpeg(buffer)) throw new Error('Invalid image');
        const size = dimensions(buffer);
        if (quality === 'hd' && !size) {
            await a.setStateAsync(`${prefix}.status`, 'invalidImage', true); return;
        }
        const previous = await a.getStateAsync(`${prefix}.file`);
        const slot = previous?.val === `${a.namespace}/snapshots/${id}_a.jpg` ? 'b' : 'a';
        const file = `snapshots/${id}_${slot}.jpg`;
        // Two alternating slots keep the currently referenced image intact if
        // fetching or writing the replacement fails, with bounded disk usage.
        // Namespace is local to this instance; no arbitrary paths or user-defined URLs.
        await a.setForeignObjectNotExistsAsync(a.namespace, {
            type: 'meta', common: { name: 'Ring Live snapshots', type: 'meta.user' }, native: {},
        });
        if (this.stopped) return;
        await a.writeFileAsync(a.namespace, file, buffer);
        if (this.stopped) return;
        const receivedAt = Date.now();
        const at = typeof result.capturedAt === 'number' && Number.isFinite(result.capturedAt) &&
            result.capturedAt > 0 && result.capturedAt <= receivedAt + 60000 ? result.capturedAt : null;
        await a.setStateAsync(`${prefix}.file`, `${a.namespace}/${file}`, true);
        await a.setStateAsync(`${prefix}.url`, `/files/${a.namespace}/${file}?${receivedAt}`, true);
        await a.setStateAsync(`${prefix}.moment`, at, true);
        await a.setStateAsync(`${prefix}.receivedAt`, receivedAt, true);
        await a.setStateAsync(`${prefix}.quality`, quality === 'hd' ? 'hd' : 'standard', true);
        await a.setStateAsync(`${prefix}.width`, size?.width ?? null, true);
        await a.setStateAsync(`${prefix}.height`, size?.height ?? null, true);
        await a.setStateAsync(`${prefix}.status`, 'ready', true);
    }

    async stop() { this.stopped = true; await Promise.allSettled([...this.pending.values()]); }
}
module.exports = { capture, SnapshotController, MAX_IMAGE_BYTES, jpeg };
