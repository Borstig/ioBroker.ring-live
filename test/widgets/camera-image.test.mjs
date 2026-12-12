import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
import { checkManifest, getWebComponentSources } from '@iobroker/web-components';
import { validCamera, stateIds, selectImage, imageUrl } from '../../src-widgets/image-model.mjs';

const camera = 'ring-live.0.doorbell_123456';
const moduleUrl = 'https://example.test/iobroker/adapter/ring-live/webcomponents/camera-image.js';
const snapshot = `${camera}.Snapshot`;
const file = 'ring-live.0/snapshots/doorbell_123456_a.jpg';
test('only same-camera JPEGs are addressed, preserving reverse-proxy prefixes', () => {
    assert.equal(imageUrl(camera, file, 1000, moduleUrl), 'https://example.test/iobroker/ring-live.0/snapshots/doorbell_123456_a.jpg?v=1000');
    assert.equal(imageUrl(camera, file, 1000, moduleUrl, 'admin'), 'https://example.test/iobroker/files/ring-live.0/snapshots/doorbell_123456_a.jpg?v=1000');
    for (const bad of ['https://evil.test/image.jpg', 'ring-live.0/../session.json', 'ring-live.1/snapshots/doorbell_123456_a.jpg', 'ring-live.0/snapshots/doorbell_999_a.jpg', file + '?token=private', 'ring-live.0/events/../x.jpg']) assert.equal(imageUrl(camera, bad, 1, moduleUrl), null);
    assert.equal(validCamera('javascript:alert(1)'), false);
    assert.deepEqual(stateIds({ camera: '*' }), []);
});
test('newest selection compares receipt times without inventing capture times', () => {
    const states = {
        [`${snapshot}.file`]: { val: file }, [`${snapshot}.receivedAt`]: { val: 1000 },
        [`${camera}.Archive.latest.file`]: { val: 'event.jpg' }, [`${camera}.Archive.latest.receivedAt`]: { val: 2000 },
    };
    assert.equal(selectImage({ camera }, states).file, 'event.jpg');
    assert.equal(selectImage({ camera, source: 'snapshot' }, states).capturedAt, null);
    assert.equal(selectImage({ camera, source: 'motion' }, states), null);
});
test('manifest and adapter registration match the official contract', async () => {
    const manifest = JSON.parse(await readFile(new URL('../../admin/webcomponents/camera-image.json', import.meta.url)));
    assert.equal(checkManifest(manifest), null);
    const pkg = JSON.parse(await readFile(new URL('../../io-package.json', import.meta.url)));
    assert.deepEqual(pkg.common.webComponents, ['webcomponents/camera-image.json', 'webcomponents/video-archive.json', 'webcomponents/live-video.json']);
    const sources = getWebComponentSources([{ _id: 'system.adapter.ring-live.0', common: pkg.common }], 'https://example.test/iobroker/vis-2/edit.html');
    assert.equal(sources.length, 3);
    assert.equal(sources[0].url, 'https://example.test/iobroker/adapter/ring-live/webcomponents/camera-image.json');
});

const tick = () => new Promise(resolve => setImmediate(resolve));
test('bundled widget follows host lifecycle, retains DOM, writes only after a click and never in edit mode', async () => {
    const window = new Window({ url: 'https://example.test/iobroker/vis-2/index.html', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
    for (const name of ['window', 'document', 'HTMLElement', 'customElements', 'CustomEvent']) globalThis[name] = name === 'window' ? window : window[name];
    const source = (await readFile(new URL('../../admin/webcomponents/camera-image.js', import.meta.url), 'utf8')).replaceAll('import.meta.url', JSON.stringify(moduleUrl));
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const values = { [`${snapshot}.file`]: { val: file }, [`${snapshot}.receivedAt`]: { val: 1700000000000 }, [`${camera}.Info.description`]: { val: '<img src=x onerror=alert(1)>' }, [`${snapshot}.status`]: { val: 'ready' } };
    const subscribed = new Map(), writes = [];
    const socket = {
        systemLang: 'de',
        async subscribeState(ids, cb) { for (const id of ids) subscribed.set(id, cb); },
        unsubscribeState(ids) { for (const id of ids) subscribed.delete(id); },
        async getState(id) { return values[id] || null; }, async getObject() { return null; },
        async setState(...args) { writes.push(args); },
    };
    const widget = window.document.createElement('iob-ring-live-image');
    widget.settings = { camera, showSourcePicker: true }; window.document.body.append(widget); await tick();
    assert.match(widget.shadowRoot.textContent, /Waiting/);
    widget.socket = socket; await tick(); await tick();
    const image = widget.shadowRoot.querySelector('img'), button = widget.shadowRoot.querySelector('button');
    assert.equal(subscribed.size, 14);
    assert.equal(writes.length, 0);
    assert.match(image.src, /\/iobroker\/ring-live\.0\/snapshots\//);
    assert.match(widget.shadowRoot.querySelector('h2').textContent, /<img/);
    assert.equal(widget.shadowRoot.querySelectorAll('img').length, 1);
    const picker = widget.shadowRoot.querySelector('select');
    assert.equal(picker.options.length, 3); assert.equal(picker.hidden, false);
    subscribed.get(`${camera}.Archive.motion.file`)(`${camera}.Archive.motion.file`, { val: 'ring-live.0/events/doorbell_123456_1699999999000_12345678-1234-1234-1234-123456789012.jpg' });
    subscribed.get(`${camera}.Archive.motion.receivedAt`)(`${camera}.Archive.motion.receivedAt`, { val: 1699999999000 });
    await tick(); picker.value = 'motion'; picker.dispatchEvent(new window.Event('change'));
    assert.match(image.src, /\/events\//); assert.equal(writes.length, 0);
    picker.focus(); subscribed.get(`${snapshot}.receivedAt`)(`${snapshot}.receivedAt`, { val: 1700000000500 }); await tick();
    assert.match(image.src, /\/events\//); assert.equal(widget.shadowRoot.activeElement, picker);
    picker.value = 'latest'; picker.dispatchEvent(new window.Event('change')); assert.match(image.src, /\/snapshots\//);
    button.focus();
    subscribed.get(`${snapshot}.receivedAt`)(`${snapshot}.receivedAt`, { val: 1700000001000 }); await tick();
    assert.equal(widget.shadowRoot.querySelector('img'), image);
    assert.equal(widget.shadowRoot.activeElement, button);
    assert.match(image.src, /1700000001000/);
    widget.editMode = true; await tick(); assert.equal(picker.disabled, true); button.click(); await tick(); assert.equal(writes.length, 0);
    widget.editMode = false; await tick(); button.click(); await tick(); assert.deepEqual(writes, [[`${snapshot}.request`, true]]);
    subscribed.get(`${snapshot}.status`)(`${snapshot}.status`, { val: 'requesting' }); await tick(); assert.equal(button.disabled, true);
    subscribed.get(`${snapshot}.status`)(`${snapshot}.status`, { val: 'offline' }); await tick(); assert.match(widget.shadowRoot.querySelector('[role=status]').textContent, /bisherige Bild/);
    image.dispatchEvent(new window.Event('error')); assert.match(widget.shadowRoot.querySelector('[role=status]').textContent, /Dateizugriff/);
    widget.remove(); assert.equal(subscribed.size, 0);
    window.document.body.append(widget); await tick(); await tick(); assert.equal(subscribed.size, 14);
    widget.settings = { camera: 'ring-live.1.camera_42', showSnapshot: false }; await tick();
    assert.ok([...subscribed.keys()].every(id => id.startsWith('ring-live.1.camera_42.')));
    assert.equal(image.hasAttribute('src'), false); assert.equal(button.hidden, true);
    widget.remove(); assert.equal(subscribed.size, 0);
    window.happyDOM.abort();
});
