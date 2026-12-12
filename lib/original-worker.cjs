'use strict';
// Dedicated process: original Ring-MQTT device/runtime singletons never share
// state with another adapter, nor with the productive Ring-MQTT container.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { PushDiagnostics } = require('./push-diagnostics');
const { forcePushIPv4 } = require('./push-ipv4');
const { RegistrationTrace } = require('./registration-trace');
const { CameraBridge } = require('./camera-bridge');
const { capture } = require('./snapshot');
const { HdCapture } = require('./hd-snapshot');
const hdCapture = new HdCapture();
const { VideoCapture } = require('./video-capture');
const videoCapture = new VideoCapture();
const { LiveVideo } = require('./live-video');
const liveVideo = new LiveVideo();
const root = path.join(__dirname, '../vendor/ring-mqtt');
const load = name => import(pathToFileURL(path.join(root, name)).href);
let ring, cameraBridge, diagnostic, trace, restoreTrace, restoreNetwork, stopping = false, started = false, nextId = 0;
const pendingTokens = new Map();
const snapshotsInProgress = new Set();
const send = message => { if (process.connected) process.send(message); };

async function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    if (ring) ring.mqttConnected = false;
    hdCapture.stop();
    videoCapture.stop();
    liveVideo.close();
    cameraBridge?.stop();
    ring?.client?.disconnect();
    diagnostic?.stop();
    restoreNetwork?.();
    // Let the parent acknowledge the final encrypted session writes.
    await Promise.allSettled([...pendingTokens.values()].map(item => item.promise));
    restoreTrace?.();
    process.exit(code);
}
process.on('message', message => {
    if (message?.type === 'tokenSaved') {
        const pending = pendingTokens.get(message.id);
        if (pending) {
            trace?.savedToken(pending.token);
            pendingTokens.delete(message.id);
            pending.resolve();
        }
    } else if (message?.type === 'cancelVideo') videoCapture.cancel();
    else if (message?.type === 'live') void live(message);
    else if (message?.type === 'video') void video(message);
    else if (message?.type === 'snapshot') void snapshot(message);
    else if (message?.type === 'stop') void shutdown();
    else if (message?.type === 'start' && !started) {
        started = true;
        start(message).catch(() => {
            send({ type: 'failure', code: 'startupFailed' });
            void shutdown(1);
        });
    }
});
async function snapshot({ id, requestId, quality }) {
    if (stopping) return;
    if ((quality === 'hd' && (videoCapture.active || liveVideo.active)) || snapshotsInProgress.has(id) || snapshotsInProgress.size >= 2) {
        send({ type: 'snapshotResult', requestId, result: { status: 'busy' } }); return;
    }
    snapshotsInProgress.add(id);
    try {
        const camera = cameraBridge?.active.get(id);
        const result = quality === 'hd' ? await hdCapture.capture(camera) : await capture(camera);
        if (!stopping) send({ type: 'snapshotResult', requestId, result });
    } finally { snapshotsInProgress.delete(id); }
}
async function video({ id, requestId, file, seconds }) {
    if (stopping) return;
    if (hdCapture.active || videoCapture.active || liveVideo.active || typeof file !== 'string' || !path.isAbsolute(file) || path.basename(file) !== 'clip.mp4') {
        send({ type: 'videoResult', requestId, result: { status: 'busy' } }); return;
    }
    const result = await videoCapture.capture(cameraBridge?.active.get(id), file, seconds);
    if (!stopping) send({ type: 'videoResult', requestId, result });
}
async function live({requestId, action, id, owner, key, sdp}) {
    if(stopping)return;
    let result;
    if(action==='start') result=hdCapture.active||videoCapture.active ? {status:'busy'} : await liveVideo.start(cameraBridge?.active.get(id),owner,sdp);
    else result=liveVideo.control(owner,key,action==='stop');
    if(!stopping)send({type:'liveResult',requestId,result});
}
process.on('disconnect', () => process.exit(1));
process.on('SIGTERM', () => { void shutdown(); });
process.on('unhandledRejection', () => {
    send({ type: 'failure', code: 'runtimeFailed' });
    void shutdown(1);
});

async function start({ refreshToken, systemId }) {
    if (typeof refreshToken !== 'string' || typeof systemId !== 'string') throw Error();
    process.env.DEBUG = '';
    restoreNetwork = forcePushIPv4(signal => send({ type: 'diagnostic', signal }));
    const req = createRequire(require.resolve('@tsightler/ring-client-api'));
    const { RingRestClient } = await import('@tsightler/ring-client-api/rest-client');
    const { RingCamera } = await import('@tsightler/ring-client-api');
    cameraBridge = new CameraBridge(RingCamera, send, (camera, data) => {
        if (camera.isDoorbot) trace?.deviceFlags(data);
    });
    trace = new RegistrationTrace(report => send({ type: 'registration', report }));
    restoreTrace = trace.observe(RingRestClient.prototype);
    trace.savedToken(refreshToken); // Loaded from the parent's persisted session.
    const { useLogger } = await import('@tsightler/ring-client-api/util');
    useLogger({ logInfo() {}, logError() { send({ type: 'diagnostic', signal: 'receiverError' }); } });
    const logger = req(path.join(path.dirname(req.resolve('@eneris/push-receiver')), 'utils/logger.js')).default;
    diagnostic = new PushDiagnostics(req('@eneris/push-receiver').PushReceiver, logger,
        signal => send({ type: 'diagnostic', signal }));
    const state = (await load('lib/state.js')).default;
    state.data = { ring_token: refreshToken, systemId, devices: {} };
    state.valid = true;
    state.saveStateFile = async () => {};
    state.updateToken = token => {
        if (stopping) return;
        state.data.ring_token = token;
        const id = ++nextId;
        let resolve;
        const promise = new Promise(done => { resolve = done; });
        pendingTokens.set(id, { promise, resolve, token });
        send({ type: 'token', id, token });
    };
    // The event-only milestone deliberately does not start video, snapshot or
    // MQTT services. Original authentication/discovery/event processing remain.
    state.getDeviceSavedState = () => ({ snapshot: { mode: 'Disabled', autoInterval: false } });
    (await load('lib/go2rtc.js')).default.started = true;
    ring = (await load('lib/ring.js')).default;
    if (!await ring.init(state)) throw Error();
    if (stopping) return;
    ring.mqttConnected = true; // enables original publishing/maintenance loop; no MQTT socket
    await ring.initRingData();
    if (stopping) return;
    cameraBridge.attach(ring.devices);
    await ring.publishLocations();
    await Promise.all([...pendingTokens.values()].map(item => item.promise));
    if (!stopping) send({ type: 'ready' });
}
