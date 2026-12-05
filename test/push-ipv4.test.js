'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { forcePushIPv4 } = require('../lib/push-ipv4');

test('only the FCM socket is IPv4-only, preserving callbacks, options and return value', () => {
    class Base extends EventEmitter {
        connect(options, callback) { this.options = options; this.callback = callback; return this; }
    }
    class Socket extends Base {}
    const original = Socket.prototype.connect;
    const signals = [];
    const restore = forcePushIPv4(signal => signals.push(signal), Socket);
    const socket = new Socket();
    const callback = () => {};
    const options = { host: 'mtalk.google.com', port: 5228, family: 6, autoSelectFamily: true, keepAlive: true };
    assert.equal(socket.connect(options, callback), socket);
    assert.deepEqual(socket.options, { ...options, family: 4, autoSelectFamily: false });
    assert.equal(options.family, 6);
    assert.equal(socket.callback, callback);
    assert.deepEqual(signals, ['ipv4Requested']);
    socket.remoteFamily = 'IPv4';
    socket.emit('connect');
    assert.deepEqual(signals, ['ipv4Requested', 'ipv4Connected']);
    const other = new Socket();
    const https = { host: 'api.ring.com', port: 443, family: 6 };
    other.connect(https);
    assert.equal(other.options, https);
    const wrongPort = { host: 'mtalk.google.com', port: 443 };
    other.connect(wrongPort);
    assert.equal(other.options, wrongPort);
    restore();
    assert.equal(Socket.prototype.connect, original);
    assert.equal(Object.hasOwn(Socket.prototype, 'connect'), false);
});

test('unexpected family is reported, not mislabeled as successful IPv4', () => {
    class Socket extends EventEmitter { connect() { return this; } }
    const original = Object.getOwnPropertyDescriptor(Socket.prototype, 'connect');
    const signals = [];
    const restore = forcePushIPv4(signal => signals.push(signal), Socket);
    const socket = new Socket();
    socket.connect({ host: 'mtalk.google.com', port: 5228 });
    socket.remoteFamily = 'IPv6';
    socket.emit('connect');
    assert.deepEqual(signals, ['ipv4Requested', 'unexpectedPushFamily']);
    restore();
    assert.deepEqual(Object.getOwnPropertyDescriptor(Socket.prototype, 'connect'), original);
});
