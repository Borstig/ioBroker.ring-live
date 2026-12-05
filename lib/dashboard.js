'use strict';
const { validId, sanitizeInfo, definitions } = require('./device-info');

async function dashboard(adapter) {
    const read = async id => (await adapter.getStateAsync(id))?.val ?? null;
    const ids = [...adapter.knownDevices].filter(validId);
    const cameras = await Promise.all(ids.map(async id => {
        const info = Object.fromEntries(await Promise.all(Object.keys(definitions).map(async key => [key, await read(`${id}.Info.${key}`)])));
        const values = Object.fromEntries(await Promise.all(['lastReceived', 'lastMotionReceived', 'Snapshot.status', 'Snapshot.url', 'Snapshot.moment', 'Snapshot.receivedAt', 'Snapshot.quality', 'Snapshot.width', 'Snapshot.height'].map(async key => [key, await read(`${id}.${key}`)])));
        const url = values['Snapshot.url'];
        const expected = `/files/${adapter.namespace}/snapshots/${id}_`;
        const safeUrl = typeof url === 'string' && url.startsWith(expected) && /^[ab]\.jpg\?[0-9]+$/.test(url.slice(expected.length)) ? url : null;
        const time = value => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
        return { id, archive: adapter.archive?.view(id), videos: adapter.video?.view(id), info: sanitizeInfo(info), lastPress: time(values.lastReceived), lastMotion: time(values.lastMotionReceived), snapshot: {
            status: typeof values['Snapshot.status'] === 'string' ? values['Snapshot.status'].slice(0, 40) : 'idle',
            quality: values['Snapshot.quality'] === 'hd' ? 'hd' : 'standard', width: time(values['Snapshot.width']), height: time(values['Snapshot.height']),
            url: safeUrl, moment: time(values['Snapshot.moment']), receivedAt: time(values['Snapshot.receivedAt']),
        } };
    }));
    return { connected: await read('info.connection') === true, cameras };
}
module.exports = { dashboard };
