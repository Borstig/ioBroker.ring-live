'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { projectInfo } = require('../lib/device-info');
const { CameraBridge } = require('../lib/camera-bridge');

class Stream {
    constructor(value) { this.value = value; this.listeners = new Set(); }
    subscribe(callback) {
        this.listeners.add(callback);
        if (this.value !== undefined) callback(this.value);
        return { unsubscribe: () => this.listeners.delete(callback) };
    }
    next(value) { this.value = value; for (const listener of this.listeners) listener(value); }
}
function fixture() {
    class Camera {
        constructor(id, isDoorbot) {
            this.id = id; this.isDoorbot = isDoorbot; this.name = 'Fixture camera';
            this.model = 'Fixture'; this.data = { kind: 'fixture', battery_life: '0', battery_life_2: '64' };
            this.hasBattery = true; this.hasLight = false; this.hasSiren = false;
            this.onData = new Stream(this.data); this.onNewNotification = new Stream();
            this.calls = 0;
        }
        async getHealth() { this.calls++; return this.response; }
        processPushNotification(notification) { this.onNewNotification.next(notification); return 'original-result'; }
    }
    const messages = [];
    const original = Camera.prototype.getHealth;
    const bridge = new CameraBridge(Camera, message => messages.push(message));
    return { Camera, messages, bridge, original };
}

test('all cameras are discovered, preserving doorbell IDs and individual battery slots including zero', async t => {
    const f = fixture(); t.after(() => f.bridge.stop());
    const doorbell = new f.Camera(1, true), camera = new f.Camera(2, false);
    doorbell.response = { battery_percentage: '0', second_battery_percentage: '64', wifi_name: 'test-wifi', latest_signal_strength: '-57', firmware: '1.2.3', secret: 'private' };
    const result = await doorbell.getHealth(); // original discovery already makes this request
    f.bridge.attach([{ device: doorbell }, { device: camera }, { device: { id: 3 } }]);
    const devices = f.messages.find(x => x.type === 'devices').devices;
    assert.deepEqual(devices.map(x => x.id), ['doorbell_1', 'camera_2']);
    assert.equal(devices[0].info.battery_percentage, 0);
    assert.equal(devices[0].info.second_battery_percentage, 64);
    assert.equal(devices[0].info.latest_signal_strength, -57);
    assert.equal(doorbell.calls, 1); // observer/attach adds no API calls
    assert.equal(result, doorbell.response);
    assert.equal(JSON.stringify(f.messages).includes('private'), false);
    doorbell.data = { ...doorbell.data, health: { battery_percentage: '25' } };
    doorbell.onData.next(doorbell.data);
    assert.equal(f.messages.at(-1).info.battery_percentage, 25);
});

test('motion and ding retain exact string IDs and shutdown restores all hooks', async () => {
    const f = fixture(); const camera = new f.Camera(1, true);
    const originalPush = camera.processPushNotification;
    f.bridge.attach([{ device: camera }]);
    for (const kind of ['motion', 'ding']) {
        const notification = { android_config: { category: `com.ring.pn.live-event.${kind}` }, data: { event: { ding: { id: '9007199254740993999' } } }, secret: 'private' };
        assert.equal(camera.processPushNotification(notification), 'original-result');
    }
    assert.deepEqual(f.messages.filter(x => x.type === 'notification').map(x => [x.kind, x.eventId]), [
        ['motion', '9007199254740993999'], ['ding', '9007199254740993999'],
    ]);
    assert.equal(JSON.stringify(f.messages).includes('private'), false);
    f.bridge.stop();
    assert.equal(camera.processPushNotification, originalPush);
    assert.equal(f.Camera.prototype.getHealth, f.original);
    const count = f.messages.length;
    camera.onData.next(camera.data);
    camera.processPushNotification({});
    await camera.getHealth();
    assert.equal(f.messages.length, count);
});

test('missing or malformed information stays unknown and never leaks arbitrary fields', () => {
    const info = projectInfo({ data: { battery_life: '', battery_life_2: 'bad' } }, {
        firmware: { token: 'private' }, wifi_name: null, latest_signal_strength: 'bad', battery_percentage: false,
    });
    for (const key of ['battery_percentage', 'second_battery_percentage', 'firmware', 'wifi_name', 'latest_signal_strength', 'hasLight']) {
        assert.equal(info[key], null);
    }
    assert.equal(JSON.stringify(info).includes('private'), false);
    assert.equal(projectInfo({ data: { battery_life: '101' } }).battery_percentage, null);
});

test('health observation preserves failures and a late response after shutdown produces no updates', async () => {
    const f = fixture(); const camera = new f.Camera(1, true);
    f.bridge.attach([{ device: camera }]);
    const failure = new Error('test failure');
    camera.response = Promise.reject(failure);
    await assert.rejects(camera.getHealth(), error => error === failure);
    let resolve;
    camera.response = new Promise(done => { resolve = done; });
    const pending = camera.getHealth();
    f.bridge.stop();
    const count = f.messages.length;
    resolve({ firmware: 'new' });
    assert.deepEqual(await pending, { firmware: 'new' });
    assert.equal(f.messages.length, count);
});
