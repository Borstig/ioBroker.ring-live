'use strict';
const tls = require('node:tls');

// Scoped to the dedicated runtime process. Only this known PushReceiver
// endpoint is changed; Ring HTTPS, ioBroker and other containers are untouched.
function forcePushIPv4(report, Socket = tls.TLSSocket) {
    const prototype = Socket.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'connect');
    const original = prototype.connect;
    let active = true;
    const notify = signal => { if (active) { try { report(signal); } catch {} } };
    function connect(options, ...args) {
        if (options && typeof options === 'object' && options.host === 'mtalk.google.com' && Number(options.port) === 5228) {
            notify('ipv4Requested');
            this.once('connect', () => notify(this.remoteFamily === 'IPv4' ? 'ipv4Connected' : 'unexpectedPushFamily'));
            return original.call(this, { ...options, family: 4, autoSelectFamily: false }, ...args);
        }
        return original.call(this, options, ...args);
    }
    prototype.connect = connect;
    return () => {
        active = false;
        if (prototype.connect !== connect) return;
        if (descriptor) Object.defineProperty(prototype, 'connect', descriptor);
        else delete prototype.connect;
    };
}
module.exports = { forcePushIPv4 };
