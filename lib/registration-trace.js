'use strict';
const { createHash } = require('node:crypto');
const fingerprint = value => typeof value === 'string' && value.length
    ? createHash('sha256').update(value).digest('hex') : undefined;
const flag = value => typeof value === 'boolean' ? value : null;
const labels = ['waiting', 'sessionSaved', 'registrationRequestFailed', 'registrationResponseObserved', 'deviceSubscriptionFlags', 'subscriptionResponseObserved'];
const bools = ['requestSucceeded', 'bodyReportsError', 'returnedTokenMatches', 'savedTokenMatches',
    'returnedOsIsAndroid', 'returnedPushServiceIsFcm', 'doorbellSubscribed', 'motionSubscribed'];
const counts = ['subscriptionRequestsBeforeRegistration', 'subscriptionRequestsAfterRegistration',
    'subscriptionRequestsSucceeded', 'subscriptionRequestsFailed'];
function safeReport(report) {
    const output = { label: labels.includes(report?.label) ? report.label : 'waiting' };
    for (const key of bools) output[key] = flag(report?.[key]);
    for (const key of counts) output[key] = Number.isSafeInteger(report?.[key]) && report[key] >= 0 ? report[key] : 0;
    output.responseBodyKind = ['object', 'text', 'empty'].includes(report?.responseBodyKind) ? report.responseBodyKind : null;
    return output;
}
const bodyError = body => Boolean(body.error || (Array.isArray(body.errors) ? body.errors.length : body.errors));

// Observer only: no retries, re-subscriptions, token changes or extra requests.
// Snapshots contain booleans, counts and fixed labels, never request/response data.
class RegistrationTrace {
    #registeredToken;
    #savedToken;
    #report;
    #flagsSeen = false;
    constructor(report = () => {}) {
        this.#report = report;
        this.status = { requestSucceeded: false, bodyReportsError: null,
            returnedTokenMatches: null, savedTokenMatches: null,
            returnedOsIsAndroid: null, returnedPushServiceIsFcm: null,
            subscriptionRequestsBeforeRegistration: 0, subscriptionRequestsAfterRegistration: 0,
            subscriptionRequestsSucceeded: 0, subscriptionRequestsFailed: 0,
            doorbellSubscribed: null, motionSubscribed: null, responseBodyKind: null };
    }
    snapshot() { return { ...this.status }; }
    publish(label, extra = {}) {
        try { this.#report(safeReport({ label, ...this.snapshot(), ...extra })); } catch {}
    }
    savedToken(wrapped) {
        try {
            const data = JSON.parse(Buffer.from(wrapped, 'base64').toString('utf8'));
            this.#savedToken = fingerprint(data.pnc?.fcm?.token);
        } catch { this.#savedToken = undefined; }
        this.updateMatch();
        this.publish('sessionSaved');
    }
    updateMatch() {
        this.status.savedTokenMatches = this.#registeredToken && this.#savedToken
            ? this.#registeredToken === this.#savedToken : null;
    }
    observe(client) {
        const descriptor = Object.getOwnPropertyDescriptor(client, 'request');
        const original = client.request;
        const trace = this;
        client.request = async function (...args) {
            const options = args[0];
            const registration = options?.method === 'PATCH' &&
                options.url === 'https://api.ring.com/clients_api/device' &&
                typeof options.json?.device?.push_notification_token === 'string';
            const subscription = options?.method === 'POST' &&
                typeof options.url === 'string' &&
                /^https:\/\/api\.ring\.com\/clients_api\/doorbots\/[0-9]+\/(subscribe|motions_subscribe)$/.test(options.url);
            if (subscription) {
                trace.status[trace.status.requestSucceeded && !trace.status.bodyReportsError
                    ? 'subscriptionRequestsAfterRegistration' : 'subscriptionRequestsBeforeRegistration']++;
            }
            let result;
            try { result = await original.apply(this, args); }
            catch (error) {
                if (registration) {
                    trace.#registeredToken = undefined;
                    trace.status.requestSucceeded = false;
                    trace.status.returnedTokenMatches = null;
                    trace.status.returnedOsIsAndroid = null;
                    trace.status.returnedPushServiceIsFcm = null;
                    trace.status.bodyReportsError = null;
                    trace.status.responseBodyKind = null;
                    trace.updateMatch();
                    trace.publish('registrationRequestFailed');
                }
                if (subscription) {
                    trace.status.subscriptionRequestsFailed++;
                    trace.publish('subscriptionResponseObserved');
                }
                throw error;
            }
            if (registration) {
                trace.#registeredToken = fingerprint(options.json.device.push_notification_token);
                trace.status.requestSucceeded = true; // HTTP success is NOT registration proof.
                const isObject = result !== null && typeof result === 'object' && !Array.isArray(result);
                const body = isObject ? result : {};
                trace.status.responseBodyKind = isObject ? 'object' : result == null || result === '' ? 'empty' : 'text';
                trace.status.bodyReportsError = isObject ? bodyError(body) : null;
                const device = body.device && typeof body.device === 'object' ? body.device : body;
                const returned = fingerprint(device.push_notification_token);
                trace.status.returnedTokenMatches = returned ? returned === trace.#registeredToken : null;
                trace.status.returnedOsIsAndroid = typeof device.os === 'string' ? device.os === 'android' : null;
                trace.status.returnedPushServiceIsFcm = typeof device.metadata?.pn_service === 'string'
                    ? device.metadata.pn_service === 'fcm' : null;
                trace.updateMatch();
                trace.publish('registrationResponseObserved');
            }
            if (subscription) {
                if (result && typeof result === 'object' && bodyError(result)) trace.status.subscriptionRequestsFailed++;
                else trace.status.subscriptionRequestsSucceeded++;
                trace.publish('subscriptionResponseObserved');
            }
            return result;
        };
        const wrapper = client.request;
        return () => {
            if (client.request !== wrapper) return;
            if (descriptor) Object.defineProperty(client, 'request', descriptor);
            else delete client.request;
        };
    }
    deviceFlags(data) {
        const doorbellSubscribed = flag(data?.subscribed);
        const motionSubscribed = flag(data?.subscribed_motions);
        if (this.#flagsSeen && this.status.doorbellSubscribed === doorbellSubscribed && this.status.motionSubscribed === motionSubscribed) return;
        this.#flagsSeen = true;
        Object.assign(this.status, { doorbellSubscribed, motionSubscribed });
        this.publish('deviceSubscriptionFlags');
    }
}
module.exports = { RegistrationTrace, safeReport };
