'use strict';

// Diagnostic hooks for the pinned push-receiver 4.3.1 only. Installed in this
// adapter's separate process (compact=false); never modifies files or console.
class PushDiagnostics {
    constructor(Receiver, logger, report) {
        this.receivers = new Set();
        this.stopped = false;
        this.restore = [];
        const diagnostic = this;
        const emit = Receiver.prototype.emit;
        const on = Receiver.prototype.on;
        if (typeof emit !== 'function' || typeof on !== 'function' || typeof logger.warn !== 'function') {
            throw new Error('Unsupported push receiver interface');
        }
        this.report = event => {
            if (this.stopped) return;
            // Diagnostic sinks must not interfere with the notification client.
            try { report(event); } catch { /* diagnostic output is best effort */ }
        };
        this.replace(Receiver.prototype, 'on', function (...args) {
            if (!diagnostic.stopped && !diagnostic.receivers.has(this)) {
                diagnostic.receivers.add(this);
                diagnostic.report('created');
            }
            return on.apply(this, args);
        });
        this.replace(Receiver.prototype, 'emit', function (event, ...args) {
            const names = {
                ON_CONNECT: 'connected', ON_READY: 'ready', ON_DISCONNECT: 'disconnected',
                ON_MESSAGE_RECEIVED: 'message', ON_CREDENTIALS_CHANGE: 'credentials',
            };
            if (names[event]) diagnostic.report(names[event]);
            return emit.call(this, event, ...args);
        });
        // Classify fixed prefixes only. Payloads, tokens, error text and keys
        // are never passed to the sink, nor forwarded to the console.
        this.replace(logger, 'warn', (...args) => {
            const message = typeof args[0] === 'string' ? args[0] : '';
            if (message.startsWith('Message dropped as it could not be decrypted:')) this.report('decryptError');
            else if (message.includes('PHONE_REGISTRATION_ERROR')) this.report('registrationRetry');
            else if (!message.startsWith('Retry...')) this.report('receiverWarning');
        });
        this.replace(logger, 'error', () => this.report('receiverError'));
    }

    replace(target, key, value) {
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        target[key] = value;
        this.restore.push(() => {
            if (descriptor) Object.defineProperty(target, key, descriptor);
            else delete target[key];
        });
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;
        for (const receiver of this.receivers) {
            try { receiver.destroy(); } catch { /* finish cleanup */ }
        }
        for (const restore of this.restore.reverse()) restore();
    }
}
module.exports = { PushDiagnostics };
