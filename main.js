'use strict';
const utils = require('@iobroker/adapter-core');
const path = require('node:path');
const { SessionStore } = require('./lib/session-store');
const { OriginalTransport } = require('./lib/original-transport');
const { safeReport } = require('./lib/registration-trace');
const { AdminLogin } = require('./lib/admin-login');
const { definitions, validId, sanitizeInfo } = require('./lib/device-info');
const { SnapshotController } = require('./lib/snapshot');
const { dashboard } = require('./lib/dashboard');
const { EventArchive } = require('./lib/event-archive');
const { ArchiveStates } = require('./lib/archive-states');
const { VideoLibrary } = require('./lib/video-library');

class RingLive extends utils.Adapter {
    constructor(options = {}) {
        super({ ...options, name: 'ring-live' });
        this.stopping = false;
        this.pulseTimers = new Map();
        this.knownDevices = new Set();
        this.rawCount = 0;
        this.notificationCount = 0;
        this.hasLivePress = false;
        this.hasLiveMotion = false;
        this.receiverCounts = { message: 0, decryptError: 0, registrationRetry: 0 };
        this.adminLogin = new AdminLogin((token, systemId) => this.applyLogin(token, systemId));
        this.on('message', message => { void this.loginMessage(message); });
        this.on('stateChange', (id, state) => {
            void this.snapshotStateChange(id, state).catch(() => this.log.warn('Schnappschuss konnte nicht angefordert werden.'));
        });
        this.on('ready', () => this.start().catch(async () => {
            if (this.stopping) return;
            this.log.error('Ring-Empfang konnte nicht gestartet werden.');
            await this.transport?.stop();
            if (this.archiveTimer) this.clearTimeout(this.archiveTimer);
            await this.archive?.stop();
            await this.video?.stop();
            await this.setStateAsync('info.connection', false, true);
        }));
        this.on('unload', callback => this.stop(callback));
    }

    async start() {
        this.rawCount = 0;
        this.notificationCount = 0;
        this.hasLivePress = false;
        this.hasLiveMotion = false;
        this.lastRegistrationReport = undefined;
        this.receiverCounts = { message: 0, decryptError: 0, registrationRetry: 0 };
        for (const [id, value] of Object.entries({
            connection: false, pushReceived: false, pushStatus: 'waiting',
            motionReceived: false,
            rawPushCount: 0, notificationCount: 0, lastNotificationKind: '',
            receiverStatus: 'waiting', receiverLastSignal: '',
            pushNetwork: 'waiting',
            receiverMessageCount: 0, decryptErrorCount: 0, registrationRetryCount: 0,
        })) await this.setStateAsync(`info.${id}`, value, true);
        await this.setStateAsync('info.registration', JSON.stringify(safeReport({ label: 'waiting' })), true);
        const token = String(this.config.refreshToken || '').trim().replace(/^"|"$/g, '');
        this.session = new SessionStore(
            path.join(utils.getAbsoluteInstanceDataDir(this), 'session.json'),
            value => this.encrypt(value), value => this.decrypt(value),
        );
        const refreshToken = await this.session.open(token);
        if (!refreshToken) {
            this.log.error('Keine gespeicherte Anmeldung vorhanden. Bitte in den Adaptereinstellungen bei Ring anmelden.');
            return;
        }
        if (this.stopping) return;
        this.archiveStates = new ArchiveStates(this);
        this.archive = new EventArchive(this, utils.getAbsoluteInstanceDataDir(this), (id, quality) => this.transport.requestSnapshot(id, quality), this.config, { changed: () => this.archiveStates.sync(this.archive) });
        await this.archive.open();
        this.video = new VideoLibrary(this, utils.getAbsoluteInstanceDataDir(this), (id, seconds) => this.transport.requestVideo(id, seconds), this.config);
        await this.video.open();
        const cleanup = () => { this.archive.cleanup(); this.video?.cleanup(); this.archiveTimer = this.setTimeout(cleanup, 3600000); };
        this.archiveTimer = this.setTimeout(cleanup, 3600000);
        this.snapshotController = new SnapshotController(this, (id, quality) => this.transport.requestSnapshot(id, quality));
        this.transport = new OriginalTransport({
            saveToken: value => this.session.updateToken(value),
            devices: devices => this.createDevices(devices),
            deviceInfo: (id, info) => this.updateDeviceInfo(id, info),
            raw: () => this.setStateAsync('info.rawPushCount', ++this.rawCount, true),
            notification: async message => {
                if (this.stopping) return;
                await this.setStateAsync('info.notificationCount', ++this.notificationCount, true);
                await this.setStateAsync('info.lastNotificationKind', message.kind, true);
                if (['ding', 'motion'].includes(message.kind)) await this.receive(message.id, {
                    data: { event: { ding: { id: message.eventId } } },
                }, message.kind);
            },
            diagnostic: signal => this.diagnostic(signal),
            registration: async report => {
                const value = JSON.stringify(safeReport(report));
                if (value === this.lastRegistrationReport) return;
                this.lastRegistrationReport = value;
                await this.setStateAsync('info.registration', value, true);
                this.log.debug(`Ring-Push-Registrierung: ${value}`);
            },
            ready: async () => {
                if (this.stopping) return;
                await this.setStateAsync('info.connection', true, true);
                if (!this.hasLivePress && !this.hasLiveMotion) await this.setStateAsync('info.pushStatus', 'originalReady', true);
                this.log.info('Ring-Geräte geladen. Der Live-Empfang wartet auf Ereignisse.');
            },
            failure: async () => {
                await this.setStateAsync('info.connection', false, true);
                await this.setStateAsync('info.pushStatus', 'runtimeFailed', true);
                this.log.error('Ring-Empfang ist ausgefallen.');
            },
        });
        await this.transport.start({ refreshToken, systemId: this.session.data.systemId });
    }

    async loginMessage(message) {
        if (['ringLiveStart','ringLivePulse','ringLiveStop'].includes(message?.command)) {
            if(!message.callback||!/^system\.adapter\.(admin|web|vis-2)\.[0-9]+$/.test(message.from||''))return;
            let response={status:'unavailable'};
            const {id,owner,key,sdp}=message.message||{};
            if(!this.stopping&&validId(id)&&this.knownDevices.has(id)&&/^[a-f0-9-]{36}$/.test(owner||'')) {
                const action={ringLiveStart:'start',ringLivePulse:'pulse',ringLiveStop:'stop'}[message.command];
                try{response=await this.transport?.requestLive(action,{id,owner,key,sdp})||response;}catch{}
            }
            if(!this.stopping)this.sendTo(message.from,message.command,response,message.callback);
            return;
        }
        if (!message?.callback || !/^system\.adapter\.admin\.\d+$/.test(message.from || '')) return;
        if (!['ringLogin', 'ringLoginCode', 'ringLoginCancel', 'ringDashboard', 'ringDashboardSnapshot', 'ringArchive', 'ringArchiveDelete', 'ringArchiveDeleteMany', 'ringCameraOptions', 'ringVideoRecord', 'ringVideos', 'ringVideoDelete'].includes(message.command)) return;
        let response;
        try {
            if (this.stopping || !this.session) throw new Error();
            if (message.command === 'ringDashboard') response = await dashboard(this);
            else if (['ringVideoRecord', 'ringVideos', 'ringVideoDelete'].includes(message.command)) {
                const { id, key, confirmed, page } = message.message || {};
                if (!validId(id) || !this.knownDevices.has(id)) throw Error();
                if (message.command === 'ringVideoRecord') response = await this.video.trigger(id);
                else {
                    if (message.command === 'ringVideoDelete') await this.video.deleteEntry(id, key, confirmed);
                    response = this.video.view(id, page);
                }
            }
            else if (message.command === 'ringCameraOptions') response = await Promise.all([...this.knownDevices].map(async id => ({ value: id, label: String((await this.getStateAsync(`${id}.Info.description`))?.val || id) })));
            else if (['ringArchiveDelete', 'ringArchiveDeleteMany'].includes(message.command)) {
                const { id, key, confirmed, page } = message.message || {};
                if (!validId(id) || !this.knownDevices.has(id)) throw new Error();
                if (message.command === 'ringArchiveDeleteMany') await this.archive.deleteEntries(id, message.message?.keys, confirmed);
                else await this.archive.deleteEntry(id, key, confirmed);
                response = this.archive.view(id, page, message.message?.filter);
            }
            else if (message.command === 'ringArchive') {
                const id = message.message?.id;
                if (!validId(id) || !this.knownDevices.has(id)) throw new Error();
                response = this.archive?.view(id, message.message?.page, message.message?.filter) || { entries: [], total: 0, available: false };
            }
            else if (message.command === 'ringDashboardSnapshot') {
                const id = message.message?.id;
                if (!validId(id) || !this.knownDevices.has(id)) throw new Error();
                await this.snapshotController.trigger(id, message.message?.quality);
                response = { ok: true };
            }
            else if (message.command === 'ringLogin') response = await this.adminLogin.begin(message.message);
            else if (message.command === 'ringLoginCode') response = await this.adminLogin.code(message.message);
            else response = this.adminLogin.cancel(message.message?.id);
        } catch { response = ['ringDashboard', 'ringDashboardSnapshot', 'ringArchive', 'ringArchiveDelete', 'ringArchiveDeleteMany', 'ringCameraOptions', 'ringVideoRecord', 'ringVideos', 'ringVideoDelete'].includes(message.command) ? { error: 'requestFailed' } : this.adminLogin.result('failed'); }
        if (!this.stopping) this.sendTo(message.from, message.command, response, message.callback);
    }

    async applyLogin(token, systemId) {
        if (this.stopping) throw new Error('stopping');
        // Existing reception continues throughout password/2FA entry. Switch
        // only after successful authentication and final writes of the old worker.
        await this.transport?.stop();
        await this.snapshotController?.stop();
        if (this.archiveTimer) this.clearTimeout(this.archiveTimer);
        await this.archive?.stop();
        await this.video?.stop();
        for (const timer of this.pulseTimers.values()) this.clearTimeout(timer);
        this.pulseTimers.clear();
        if (this.stopping) throw new Error('stopping');
        const configuredToken = String(this.config.refreshToken || '').trim().replace(/^"|"$/g, '');
        try { await this.session.createFromLogin(token, systemId, configuredToken); }
        catch (error) {
            // A failed atomic write leaves the previous session file intact.
            if (!this.stopping) await this.start().catch(() => {});
            throw error;
        }
        if (this.stopping) return false;
        try { await this.start(); return true; }
        catch {
            await this.transport?.stop();
            await this.setStateAsync('info.connection', false, true);
            this.log.warn('Anmeldung gespeichert. Der Ring-Empfang konnte nicht gestartet werden.');
            return false;
        }
    }

    async diagnostic(signal) {
        if (['ipv4Requested', 'ipv4Connected', 'unexpectedPushFamily'].includes(signal)) {
            await this.setStateAsync('info.pushNetwork', signal, true);
            this.log.debug(`Ring-Push-Netzwerk: ${signal}.`);
        }
        const countKeys = { message: 'receiverMessageCount', decryptError: 'decryptErrorCount', registrationRetry: 'registrationRetryCount' };
        await this.setStateAsync('info.receiverLastSignal', signal, true);
        if (['created', 'connected', 'ready', 'disconnected'].includes(signal)) {
            await this.setStateAsync('info.receiverStatus', signal, true);
            this.log.debug(`Ring-Push-Status: ${signal}.`);
        }
        if (countKeys[signal]) await this.setStateAsync(`info.${countKeys[signal]}`, ++this.receiverCounts[signal], true);
        if (['decryptError', 'receiverError', 'receiverWarning', 'registrationRetry'].includes(signal)) {
            if (signal === 'registrationRetry') this.log.debug('Ring-Push-Registrierung wird erneut versucht.');
            else this.log.warn(`Ring-Push-Diagnose: ${signal}.`);
        }
    }

    async createDevices(devices) {
        this.knownDevices.clear();
        for (const { id, name, info } of devices) {
            if (this.stopping) return;
            if (!validId(id)) throw new Error('Invalid device ID');
            await this.extendObjectAsync(id, { type: 'device', common: { name }, native: {} });
            const states = {
                ...(id.startsWith('doorbell_') ? {
                    press: { name: 'Doorbell pulse', type: 'boolean', role: 'sensor.door', def: false },
                    lastEventId: { name: 'Last received live event ID', type: 'string', role: 'text', def: '' },
                    lastReceived: { name: 'Last live press received at', type: 'number', role: 'value.time', def: 0 },
                } : {}),
                motion: { name: 'Motion event pulse', type: 'boolean', role: 'sensor.motion', def: false },
                lastMotionEventId: { name: 'Last motion event ID', type: 'string', role: 'text', def: '' },
                lastMotionReceived: { name: 'Last live motion received at', type: 'number', role: 'value.time', def: 0 },
            };
            for (const [key, common] of Object.entries(states)) {
                await this.extendObjectAsync(`${id}.${key}`, {
                    type: 'state', common: { ...common, read: true, write: false }, native: {},
                });
            }
            if (id.startsWith('doorbell_')) await this.setStateAsync(`${id}.press`, false, true);
            await this.setStateAsync(`${id}.motion`, false, true);
            await this.extendObjectAsync(`${id}.Info`, { type: 'channel', common: { name: 'Device information' }, native: {} });
            for (const [key, [type, role, label, unit]] of Object.entries(definitions)) {
                await this.extendObjectAsync(`${id}.Info.${key}`, {
                    type: 'state', common: { name: label, type, role, read: true, write: false, ...(unit ? { unit } : {}) }, native: {},
                });
            }
            this.knownDevices.add(id);
            await this.updateDeviceInfo(id, info);
            await this.snapshotController.create(id);
            await this.archiveStates.create(id);
            await this.video?.create(id);
        }
        await this.archiveStates.sync(this.archive);
        await this.subscribeStatesAsync('*.Snapshot.request');
        await this.subscribeStatesAsync('*.Video.request');
    }

    async snapshotStateChange(id, state) {
        if (this.stopping || !state || state.ack || state.val !== true || typeof id !== 'string') return;
        const prefix = `${this.namespace}.`;
        if (!id.startsWith(prefix)) return;
        const match = /^(doorbell_[0-9]+|camera_[0-9]+)\.(Snapshot|Video)\.request$/.exec(id.slice(prefix.length));
        if (!match || !this.knownDevices.has(match[1])) return;
        if (match[2] === 'Video') { await this.setStateAsync(`${match[1]}.Video.request`, false, true); await this.video?.trigger(match[1]); }
        else await this.snapshotController?.trigger(match[1]);
    }

    async updateDeviceInfo(id, info) {
        if (this.stopping || !validId(id) || !this.knownDevices.has(id)) return;
        for (const [key, value] of Object.entries(sanitizeInfo(info))) {
            await this.setStateAsync(`${id}.Info.${key}`, value, true);
        }
    }

    async receive(deviceId, notification, kind = 'ding') {
        if (this.stopping || !validId(deviceId) || !['ding', 'motion'].includes(kind)) return;
        if (kind === 'ding' && !deviceId.startsWith('doorbell_')) return;
        const eventId = notification?.data?.event?.ding?.id;
        if (eventId === undefined || eventId === null || eventId === '') {
            this.log.warn('Ereignis ohne eindeutige Ereignis-ID wurde ignoriert.');
            return;
        }
        const receivedAt = Date.now();
        const isMotion = kind === 'motion';
        const uniqueId = isMotion ? `${deviceId}:motion:${String(eventId)}` : `${deviceId}:${String(eventId)}`;
        if (!await this.session.acceptEvent(uniqueId, kind) || this.stopping) return;
        if (isMotion) this.hasLiveMotion = true;
        else this.hasLivePress = true;
        const pulse = `${deviceId}.${isMotion ? 'motion' : 'press'}`;
        const timerKey = isMotion ? `${deviceId}:motion` : deviceId;
        await this.setStateAsync(`${deviceId}.${isMotion ? 'lastMotionReceived' : 'lastReceived'}`, receivedAt, true);
        await this.setStateAsync(`${deviceId}.${isMotion ? 'lastMotionEventId' : 'lastEventId'}`, String(eventId), true);
        await this.setStateAsync(pulse, true, true);
        await this.setStateAsync(`info.${isMotion ? 'motionReceived' : 'pushReceived'}`, true, true);
        await this.setStateAsync('info.pushStatus', 'received', true);
        const previous = this.pulseTimers.get(timerKey);
        if (previous) this.clearTimeout(previous);
        this.pulseTimers.set(timerKey, this.setTimeout(() => {
            this.pulseTimers.delete(timerKey);
            this.setState(pulse, false, true);
        }, 1000));
        if (isMotion) this.log.debug(`Bewegungsereignis empfangen: ${deviceId}.`);
        else this.log.info(`Klingelereignis empfangen: ${deviceId}.`);
        this.archive?.schedule(deviceId, kind, receivedAt);
        this.video?.schedule(deviceId, kind, receivedAt, () => this.archive?.queue);
    }

    async stop(callback) {
        this.stopping = true;
        if (this.video) this.video.stopped = true;
        try {
            await this.adminLogin?.stop();
            await this.transport?.stop();
            await this.snapshotController?.stop();
            if (this.archiveTimer) this.clearTimeout(this.archiveTimer);
            await this.archive?.stop();
            await this.video?.stop();
            for (const timer of this.pulseTimers.values()) this.clearTimeout(timer);
            await this.session?.pending;
            await this.setStateAsync('info.connection', false, true);
        } catch { /* complete controller shutdown even if diagnostics fail */ }
        finally { callback(); }
    }
}
if (require.main !== module) module.exports = options => new RingLive(options);
else new RingLive();
