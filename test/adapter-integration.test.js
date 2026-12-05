'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { OriginalTransport } = require('../lib/original-transport');
const { SessionStore } = require('../lib/session-store');

for (const mode of ['configuredToken', 'directLogin']) test(`adapter receives and persists a child event after ${mode}`, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-adapter-integration-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    let press;
    const received = new Promise(resolve => { press = resolve; });
    class MockAdapter {
        constructor() {
            this.namespace = 'ring-live.0';
            this.config = { archiveDingCameras: ['doorbell_1'], archiveMotionCameras: ['camera_2'], refreshToken: mode === 'configuredToken' ? 'synthetic-configured-token' : '' };
            this.messages = [];
            this.log = Object.fromEntries(['debug', 'info', 'warn', 'error'].map(level => [level, message => this.messages.push({ level, message })]));
            this.writes = [];
            this.objects = [];
            this.files = new Map();
        }
        on() {}
        encrypt(value) { return `test-encrypted:${Buffer.from(value).toString('base64')}`; }
        decrypt(value) { return Buffer.from(value.slice(15), 'base64').toString(); }
        async extendObjectAsync(id, object) { this.objects.push({ id, object }); }
        async subscribeStatesAsync() {}
        async getStateAsync(id) { return this.writes.filter(x => x.id === id).at(-1) ? { val: this.writes.filter(x => x.id === id).at(-1).value } : null; }
        async setForeignObjectNotExistsAsync() {}
        async writeFileAsync(namespace, file, buffer) { this.lastImage = { namespace, file, buffer }; this.files.set(file, buffer); }
        async readDirAsync() { return [...this.files.keys()].filter(file => file.startsWith("events/")).map(file => ({ file: file.slice(7), isDir: false })); }
        async delFileAsync(namespace, file) { this.files.delete(file); }
        async setStateAsync(id, value) { this.writes.push({ id, value }); if (id === 'info.pushReceived' && value) press(); }
        setState() {}
        setTimeout(callback, ms) { return setTimeout(callback, ms); }
        clearTimeout(timer) { clearTimeout(timer); }
    }
    const loader = Module._load;
    Module._load = function (id, ...args) {
        if (id === '@iobroker/adapter-core') return { Adapter: MockAdapter, getAbsoluteInstanceDataDir: () => dir };
        if (id === './lib/original-transport') return {
            OriginalTransport: class extends OriginalTransport {
                constructor(sink) { super(sink, { workerFile: path.join(__dirname, 'fixtures/original-runtime.cjs') }); }
            },
        };
        return loader.call(this, id, ...args);
    };
    let create;
    try { delete require.cache[require.resolve('../main')]; create = require('../main'); } finally { Module._load = loader; }
    const adapter = create();
    const replies = [];
    adapter.sendTo = (...values) => replies.push(values);
    if (mode === 'directLogin') {
        const store = new SessionStore(path.join(dir, 'session.json'), x => adapter.encrypt(x), x => adapter.decrypt(x));
        await store.createFromLogin('synthetic-login-token', 'independent-test-identity');
    }
    try {
        await adapter.start();
        await received;
        await adapter.transport.queue;
        await adapter.archive.queue;
        assert.equal(adapter.archive.available, true);
        assert.equal(adapter.archive.entries.length, 2);
        assert.match((await adapter.getStateAsync('doorbell_1.Archive.latest.url')).val, /^\/files\/ring-live\.0\/events\/doorbell_1_/);
        assert.equal((await adapter.getStateAsync('doorbell_1.Archive.latest.kind')).val, 'ding');
        assert.equal((await adapter.getStateAsync('camera_2.Archive.motion.available')).val, true);
        assert.equal(adapter.messages.some(e => e.level === 'debug' && e.message.startsWith('Ring-Push-Registrierung')), true);
        assert.equal(adapter.messages.some(e => e.level === 'info' && e.message.startsWith('Klingelereignis')), true);
        assert.equal(adapter.messages.some(e => e.level === 'info' && /Ring-Push-|Bewegungsereignis/.test(e.message)), false);
        assert.equal(adapter.objects.some(x => x.id === 'doorbell_1.lastEventId'), true);
        assert.equal(adapter.writes.some(x => x.id === 'doorbell_1.lastEventId' && x.value === '9007199254740993001'), true);
        const saved = JSON.parse(await fs.readFile(path.join(dir, 'session.json'), 'utf8'));
        assert.notEqual(saved.token, 'fixture-rotated-token');
        assert.equal(adapter.decrypt(saved.token), 'fixture-rotated-token');
        if (mode === 'directLogin') assert.equal(saved.systemId, 'independent-test-identity');
        assert.deepEqual(saved.events, ['doorbell_1:9007199254740993001']);
        assert.deepEqual(saved.motionEvents, ['camera_2:motion:9007199254740993000']);
        assert.equal(adapter.writes.filter(x => x.id === 'camera_2.motion' && x.value === true).length, 1);
        assert.equal(adapter.objects.some(x => x.id === 'camera_2.press'), false);
        assert.equal(adapter.writes.some(x => x.id === 'camera_2.Info.battery_percentage' && x.value === 0), true);
        assert.equal(adapter.writes.some(x => x.id === 'camera_2.Info.firmware' && x.value === 'test-version'), true);
        assert.equal(JSON.stringify(adapter.writes).includes('must-not-be-exported'), false);
        await adapter.snapshotStateChange('ring-live.0.camera_2.Snapshot.request', { ack: false, val: true });
        assert.equal(adapter.lastImage.namespace, 'ring-live.0');
        assert.match(adapter.lastImage.file, /^snapshots\/camera_2_[ab]\.jpg$/);
        assert.equal(adapter.writes.some(x => x.id === 'camera_2.Snapshot.status' && x.value === 'ready'), true);
        await adapter.loginMessage({ from: 'system.adapter.admin.0', callback: {}, command: 'ringDashboard', message: {} });
        const cameraPage = replies.pop()[2];
        assert.deepEqual(cameraPage.cameras.map(x => x.id), ['doorbell_1', 'camera_2']);
        assert.equal(JSON.stringify(cameraPage).includes('fixture-rotated-token'), false);
        assert.equal(cameraPage.cameras[0].archive.total, 1);
        await adapter.loginMessage({ from: 'system.adapter.admin.0', callback: {}, command: 'ringArchive', message: { id: 'doorbell_1', page: 0 } });
        assert.equal(replies.pop()[2].entries[0].kind, 'ding');
        await adapter.loginMessage({ from: 'system.adapter.admin.0', callback: {}, command: 'ringCameraOptions', message: {} });
        assert.deepEqual(replies.pop()[2].map(x => x.value), ['doorbell_1', 'camera_2']);
        const reports = adapter.writes.filter(x => x.id === 'info.registration');
        assert.equal(reports.some(x => JSON.parse(x.value).doorbellSubscribed === true), true);
        assert.equal(JSON.stringify(reports).includes('must-not-be-logged'), false);
        const begin = adapter.adminLogin.begin;
        let attempts = 0;
        adapter.adminLogin.begin = async () => { attempts++; return { native: { _loginPassword: '', _loginMessage: 'fixture' } }; };
        await adapter.loginMessage({ from: 'system.adapter.other.0', callback: {}, command: 'ringLogin', message: {} });
        assert.equal(attempts, 0);
        await adapter.loginMessage({ from: 'system.adapter.admin.0', callback: {}, command: 'ringLogin', message: {} });
        assert.equal(attempts, 1);
        assert.equal(replies.length, 1);
        adapter.adminLogin.begin = begin;
        if (mode === 'directLogin') {
            // Exercise the real session handover with a fixture reception worker.
            assert.equal(await adapter.applyLogin('new-login-token', 'new-test-identity'), true);
            const switched = JSON.parse(await fs.readFile(path.join(dir, 'session.json'), 'utf8'));
            assert.equal(switched.systemId, 'new-test-identity');
            assert.equal(adapter.decrypt(switched.token), 'fixture-rotated-token');
            assert.equal((await fs.readdir(dir)).some(x => x.includes('.before-login-')), true);
        }
    } finally { await new Promise(resolve => adapter.stop(resolve)); }
    assert.deepEqual(adapter.writes.at(-1), { id: 'info.connection', value: false });
});
