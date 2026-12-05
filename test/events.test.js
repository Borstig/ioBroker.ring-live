'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const loader = Module._load;
class MockAdapter {
    constructor() { this.log = { warn() {}, debug() {}, info() {}, error() {} }; }
    on() {}
    async setStateAsync(id, value) { this.writes.push({ id, value }); }
    setTimeout() { return 1; }
    clearTimeout() {}
}
Module._load = function (id, ...args) {
    if (id === '@iobroker/adapter-core') return { Adapter: MockAdapter };
    return loader.call(this, id, ...args);
};
const create = require('../main');
Module._load = loader;

test('duplicate live notification produces one event update while distinct presses both pass', async () => {
    const adapter = create();
    adapter.writes = [];
    const seen = new Set();
    adapter.session = { async acceptEvent(id) {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    } };
    const event = id => ({ data: { event: { ding: { id } } } });
    await adapter.receive('doorbell_1', event('100000000000000001'));
    await adapter.receive('doorbell_1', event('100000000000000001'));
    await adapter.receive('doorbell_1', event('100000000000000002'));
    assert.equal(adapter.writes.filter(x => x.id.endsWith('.lastEventId')).length, 2);
    assert.equal(adapter.writes.filter(x => x.id.endsWith('.press') && x.value === true).length, 2);
    assert.equal(adapter.writes.filter(x => x.id === 'info.pushReceived').length, 2);
});

test('missing event ID and shutdown notifications do not trigger a pulse', async () => {
    const adapter = create();
    adapter.writes = [];
    await adapter.receive('doorbell_1', {});
    adapter.stopping = true;
    await adapter.receive('doorbell_1', { data: { event: { ding: { id: '1' } } } });
    assert.deepEqual(adapter.writes, []);
});

test('motion repeats are suppressed independently from doorbell IDs and cannot reset its pulse', async () => {
    const adapter = create();
    adapter.writes = [];
    const seen = new Set();
    adapter.session = { async acceptEvent(id) { if (seen.has(id)) return false; seen.add(id); return true; } };
    const callbacks = [];
    adapter.setTimeout = callback => { callbacks.push(callback); return callbacks.length; };
    adapter.setState = (id, value) => adapter.writes.push({ id, value });
    const event = { data: { event: { ding: { id: 'same-id' } } } };
    await adapter.receive('doorbell_1', event);
    await adapter.receive('doorbell_1', event, 'motion');
    await adapter.receive('doorbell_1', event, 'motion');
    assert.equal(adapter.pulseTimers.size, 2);
    assert.equal(adapter.writes.filter(x => x.id === 'doorbell_1.press' && x.value).length, 1);
    assert.equal(adapter.writes.filter(x => x.id === 'doorbell_1.motion' && x.value).length, 1);
    assert.equal(adapter.writes.filter(x => x.id === 'info.pushReceived').length, 1);
    callbacks[1]();
    assert.deepEqual(adapter.writes.at(-1), { id: 'doorbell_1.motion', value: false });
    assert.equal(adapter.pulseTimers.has('doorbell_1'), true);
    const count = adapter.writes.length;
    await adapter.receive('camera_2', event, 'ding');
    await adapter.receive('../invalid', event, 'motion');
    assert.equal(adapter.writes.length, count);
});
