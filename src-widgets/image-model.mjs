const cameraPattern = /^ring-live\.\d+\.(?:doorbell|camera)_\d+$/;
export const validCamera = value => typeof value === 'string' && cameraPattern.test(value);
const groups = ['Snapshot', 'Archive.latest', 'Archive.doorbell', 'Archive.motion'];
export function stateIds(settings) {
    if (!validCamera(settings.camera)) return [];
    return [`${settings.camera}.Info.description`, ...groups.flatMap(group =>
        ['file', 'receivedAt', group === 'Snapshot' ? 'moment' : 'capturedAt'].map(key => `${settings.camera}.${group}.${key}`)),
    `${settings.camera}.Snapshot.status`];
}
export function selectImage(settings, states) {
    if (!validCamera(settings.camera)) return null;
    const choices = { latest: ['Snapshot', 'Archive.latest'], snapshot: ['Snapshot'], doorbell: ['Archive.doorbell'], motion: ['Archive.motion'] };
    return (choices[settings.source || 'latest'] || choices.latest).map(group => {
        const read = key => states[`${settings.camera}.${group}.${key}`]?.val;
        const time = value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 8640000000000000 ? value : null;
        return { file: read('file'), receivedAt: time(read('receivedAt')), capturedAt: time(read(group === 'Snapshot' ? 'moment' : 'capturedAt')) };
    }).filter(image => typeof image.file === 'string' && image.file && image.receivedAt)
        .sort((a, b) => b.receivedAt - a.receivedAt)[0] || null;
}
// Only this camera's stored JPEGs, on the host's origin. Never accept arbitrary
// state-supplied URLs, credentials, traversal or a hard-coded Admin/Web port.
export function imageUrl(camera, file, receivedAt, moduleUrl, server = 'web') {
    if (!validCamera(camera) || typeof file !== 'string') return null;
    const [adapter, instance, device] = camera.split('.');
    const namespace = `${adapter}.${instance}`;
    const escaped = device.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const path = file.slice(namespace.length + 1);
    if (!file.startsWith(`${namespace}/`) || !new RegExp(`^(?:snapshots/${escaped}_[ab]\\.jpg|events/${escaped}_[a-zA-Z0-9_-]+\\.jpg)$`).test(path)) return null;
    const base = new URL(moduleUrl);
    const marker = '/adapter/ring-live/';
    const index = base.pathname.lastIndexOf(marker);
    if (index < 0 || !['http:', 'https:'].includes(base.protocol)) return null;
    const prefix = base.pathname.slice(0, index);
    const url = new URL(`${prefix}/${server === 'admin' ? 'files/' : ''}${file}`, base.origin);
    if (typeof receivedAt === 'number' && Number.isFinite(receivedAt)) url.searchParams.set('v', String(receivedAt));
    return url.href;
}
