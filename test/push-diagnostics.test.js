'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PushDiagnostics } = require('../lib/push-diagnostics');

test('receiver diagnostics preserve delivery, exclude payloads and restore inherited methods', () => {
    class Emitter {
        on(event, listener) { this.listener = listener; return 'dispose'; }
        emit(event, ...args) { this.listener?.(...args); return 42; }
    }
    class Receiver extends Emitter { destroy() { this.destroyed = true; } }
    const warn = () => assert.fail('must not leak private errors');
    const error = warn;
    const logger = { warn, error };
    const signals = [];
    const diagnostic = new PushDiagnostics(Receiver, logger, signal => signals.push(signal));
    const receiver = new Receiver();
    const payload = { secret: 'private-token-and-message' };
    let delivered;
    assert.equal(receiver.on('test', value => { delivered = value; }), 'dispose');
    assert.equal(receiver.emit('ON_MESSAGE_RECEIVED', payload), 42);
    assert.equal(delivered, payload);
    receiver.emit('ON_CONNECT');
    receiver.emit('ON_READY');
    logger.warn('Message dropped as it could not be decrypted: private details');
    logger.warn('Register request has failed with Error=PHONE_REGISTRATION_ERROR private details');
    logger.error(payload);
    assert.deepEqual(signals, ['created', 'message', 'connected', 'ready', 'decryptError', 'registrationRetry', 'receiverError']);
    assert.equal(JSON.stringify(signals).includes('private'), false);
    diagnostic.stop();
    diagnostic.stop();
    assert.equal(receiver.destroyed, true);
    assert.equal(Object.hasOwn(Receiver.prototype, 'on'), false);
    assert.equal(Object.hasOwn(Receiver.prototype, 'emit'), false);
    assert.equal(logger.warn, warn);
    assert.equal(logger.error, error);
});

test('a failed diagnostic sink does not interrupt notification delivery', () => {
    class Receiver {
        on() { return 'dispose'; }
        emit() { return 'delivered'; }
        destroy() {}
    }
    const original = Object.getOwnPropertyDescriptor(Receiver.prototype, 'emit');
    const diagnostic = new PushDiagnostics(Receiver, { warn() {}, error() {} }, () => { throw Error('unavailable database'); });
    const receiver = new Receiver();
    assert.equal(receiver.on('anything', () => {}), 'dispose');
    assert.equal(receiver.emit('ON_MESSAGE_RECEIVED', {}), 'delivered');
    diagnostic.stop();
    assert.deepEqual(Object.getOwnPropertyDescriptor(Receiver.prototype, 'emit'), original);
});

test('diagnostic interfaces resolve against the exact installed Ring client dependency', () => {
    const { createRequire } = require('node:module');
    const path = require('node:path');
    const req = createRequire(require.resolve('@tsightler/ring-client-api'));
    const { PushReceiver } = req('@eneris/push-receiver');
    const logger = req(path.join(path.dirname(req.resolve('@eneris/push-receiver')), 'utils/logger.js')).default;
    const on = PushReceiver.prototype.on;
    const emit = PushReceiver.prototype.emit;
    const diagnostic = new PushDiagnostics(PushReceiver, logger, () => {});
    diagnostic.stop();
    assert.equal(PushReceiver.prototype.on, on);
    assert.equal(PushReceiver.prototype.emit, emit);
});
