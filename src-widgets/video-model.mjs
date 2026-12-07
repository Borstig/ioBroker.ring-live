import { validCamera } from './image-model.mjs';
export function videoStateIds(settings) {
    return validCamera(settings.camera) ? [`${settings.camera}.Info.description`, `${settings.camera}.Video.archive`] : [];
}
export function videoUrl(camera, file, moduleUrl, server = 'web') {
    if (!validCamera(camera) || typeof file !== 'string' || file.length > 200) return null;
    const [adapter, instance, device] = camera.split('.');
    const prefix = `${adapter}.${instance}/videos/${device}_`;
    if (!file.startsWith(prefix) || !/^[0-9]{10,16}_[a-f0-9-]{36}\.mp4$/.test(file.slice(prefix.length))) return null;
    const base = new URL(moduleUrl), marker = '/adapter/ring-live/';
    const index = base.pathname.lastIndexOf(marker);
    if (index < 0 || !['https:', 'http:'].includes(base.protocol)) return null;
    return new URL(`${base.pathname.slice(0,index)}/${server === 'admin' ? 'files/' : ''}${file}`, base.origin).href;
}
export function parseVideoArchive(raw, camera) {
    const empty = { known: false, available: false, entries: [] };
    if (raw === null || raw === undefined) return empty;
    empty.known = true;
    if (typeof raw !== 'string' || raw.length > 128000 || !validCamera(camera)) return empty;
    try {
        const data = JSON.parse(raw);
        if (data.version !== 1 || typeof data.available !== 'boolean' || !Array.isArray(data.entries) || data.entries.length > 200 || !data.available) return empty;
        const seen = new Set();
        const entries = [];
        for (const e of data.entries) {
            if (!e || !videoUrl(camera, e.file, 'https://validation.invalid/adapter/ring-live/webcomponents/video-archive.js') || seen.has(e.file) ||
                !Number.isSafeInteger(e.eventAt) || e.eventAt <= 0 || e.eventAt > 8640000000000000 || !Number.isSafeInteger(e.receivedAt) || e.receivedAt < e.eventAt || e.receivedAt > 8640000000000000 ||
                !['manual', 'ding', 'motion'].includes(e.kind) || !Number.isFinite(e.duration) || e.duration <= 0 || e.duration > 65 || typeof e.hasAudio !== 'boolean') continue;
            seen.add(e.file);
            entries.push({ file: e.file, eventAt: e.eventAt, receivedAt: e.receivedAt, kind: e.kind, duration: e.duration, hasAudio: e.hasAudio });
        }
        return { known: true, available: true, entries: entries.sort((a,b)=>b.eventAt-a.eventAt) };
    } catch { return empty; }
}
