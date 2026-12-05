'use strict';
const { deviceId, validId, projectInfo } = require('./device-info');

// Reuse existing original-runtime health requests, with no extra polling or
// calls to Ring. Only a fixed metadata whitelist crosses the private IPC channel.
class CameraBridge {
    constructor(Camera, send, onData = () => {}) {
        this.Camera = Camera;
        this.send = send;
        this.onData = onData;
        this.health = new Map();
        this.active = new Map();
        this.subscriptions = [];
        const bridge = this;
        this.originalHealth = Camera.prototype.getHealth;
        this.healthHook = async function (...args) {
            const result = await bridge.originalHealth.apply(this, args);
            if (!bridge.stopped) {
                bridge.health.set(deviceId(this), result);
                // Observation must never turn a successful original request into
                // a failure merely because the diagnostic sink is unavailable.
                try { bridge.publish(this); } catch { /* original request is unchanged */ }
            }
            return result;
        };
        Camera.prototype.getHealth = this.healthHook;
    }

    publish(camera) {
        const id = deviceId(camera);
        if (this.active.has(id)) this.send({ type: 'deviceInfo', id, info: projectInfo(camera, this.health.get(id)) });
    }

    attach(wrappers) {
        const cameras = wrappers.map(wrapper => wrapper.device).filter(camera => camera instanceof this.Camera && validId(deviceId(camera)));
        this.send({ type: 'devices', devices: cameras.map(camera => ({
            id: deviceId(camera), name: camera.name, info: projectInfo(camera, this.health.get(deviceId(camera))),
        })) });
        for (const camera of cameras) {
            const id = deviceId(camera);
            this.active.set(id, camera);
            this.subscriptions.push(camera.onData.subscribe(data => {
                if (this.stopped) return;
                if (data?.health && typeof data.health === 'object') {
                    this.health.set(id, { ...this.health.get(id), ...data.health });
                }
                this.onData(camera, data);
                this.publish(camera);
            }));
            const original = camera.processPushNotification;
            const bridge = this;
            const hook = function (notification) {
                if (!bridge.stopped) bridge.send({ type: 'raw', id });
                return original.call(this, notification);
            };
            camera.processPushNotification = hook;
            this.subscriptions.push({ unsubscribe() { if (camera.processPushNotification === hook) camera.processPushNotification = original; } });
            this.subscriptions.push(camera.onNewNotification.subscribe(notification => {
                if (this.stopped) return;
                const category = notification?.android_config?.category;
                const kind = category === 'com.ring.pn.live-event.ding' ? 'ding'
                    : category === 'com.ring.pn.live-event.motion' ? 'motion' : 'other';
                const eventId = notification?.data?.event?.ding?.id;
                this.send({ type: 'notification', id, kind, eventId: eventId == null ? '' : String(eventId) });
            }));
        }
    }

    stop() {
        this.stopped = true;
        for (const subscription of this.subscriptions) subscription.unsubscribe();
        if (this.Camera.prototype.getHealth === this.healthHook) this.Camera.prototype.getHealth = this.originalHealth;
        this.active.clear();
        this.health.clear();
    }
}
module.exports = { CameraBridge };
