'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RegistrationTrace, safeReport } = require('../lib/registration-trace');
const token = value => Buffer.from(JSON.stringify({ rt: 'private-refresh', pnc: { fcm: { token: value } } })).toString('base64');
const request = { method: 'PATCH', url: 'https://api.ring.com/clients_api/device', json: { device: { push_notification_token: 'private-push-one' } } };

test('HTTP success without echoed registration data remains unknown, not verified', async () => {
    const trace = new RegistrationTrace();
    const client = { async request() { return { success: true }; } };
    trace.observe(client);
    await client.request(request);
    assert.equal(trace.snapshot().requestSucceeded, true);
    assert.equal(trace.snapshot().returnedTokenMatches, null);
    assert.equal(trace.snapshot().savedTokenMatches, null);
});

test('HTTP-200 application error is distinguished from request failure', async () => {
    const trace = new RegistrationTrace();
    const response = { error: 'private server detail' };
    const client = { async request() { return response; } };
    trace.observe(client);
    assert.equal(await client.request(request), response);
    assert.equal(trace.snapshot().requestSucceeded, true);
    assert.equal(trace.snapshot().bodyReportsError, true);
});

test('stored and registered push credentials are compared regardless of update ordering', async () => {
    const trace = new RegistrationTrace();
    trace.savedToken(token('private-push-one'));
    const client = { async request() { return { device: { push_notification_token: 'private-push-one' } }; } };
    trace.observe(client);
    await client.request(request);
    assert.equal(trace.snapshot().returnedTokenMatches, true);
    assert.equal(trace.snapshot().savedTokenMatches, true);
    trace.savedToken(token('private-push-two'));
    assert.equal(trace.snapshot().savedTokenMatches, false);
});

test('the observer preserves thrown error and original request identity after cleanup', async () => {
    const originalError = Error('private request body');
    const client = { marker: 1, async request() { assert.equal(this.marker, 1); throw originalError; } };
    const original = client.request;
    const trace = new RegistrationTrace();
    const stop = trace.observe(client);
    await assert.rejects(client.request(request), error => error === originalError);
    assert.equal(trace.snapshot().requestSucceeded, false);
    stop();
    assert.equal(client.request, original);
});

test('subscription timing is counted without issuing any additional network requests', async () => {
    let requests = 0;
    const client = { async request() { requests++; return {}; } };
    const trace = new RegistrationTrace();
    trace.observe(client);
    const sub = { method: 'POST', url: 'https://api.ring.com/clients_api/doorbots/1/subscribe' };
    await client.request(sub);
    await client.request(request);
    await client.request(sub);
    assert.equal(requests, 3);
    assert.equal(trace.snapshot().subscriptionRequestsBeforeRegistration, 1);
    assert.equal(trace.snapshot().subscriptionRequestsAfterRegistration, 1);
});

test('diagnostic output never contains credentials or arbitrary server error text', async () => {
    const events = [];
    const trace = new RegistrationTrace(value => events.push(value));
    const client = { async request() { return { error: 'PRIVATE_SERVER_TEXT', device: { push_notification_token: 'private-push-two' } }; } };
    trace.observe(client);
    trace.savedToken(token('private-push-one'));
    await client.request(request);
    trace.deviceFlags({ subscribed: true, subscribed_motions: 'false' });
    const output = JSON.stringify(events);
    for (const secret of ['private-refresh', 'private-push-one', 'private-push-two', 'PRIVATE_SERVER_TEXT']) assert.equal(output.includes(secret), false);
    assert.equal(events.at(-1).doorbellSubscribed, true);
    assert.equal(events.at(-1).motionSubscribed, null);
});

test('empty responses remain unknown and do not imply an error-free registration body', async () => {
    const trace = new RegistrationTrace();
    const client = { async request() { return ''; } };
    trace.observe(client);
    await client.request(request);
    assert.equal(trace.snapshot().responseBodyKind, 'empty');
    assert.equal(trace.snapshot().bodyReportsError, null);
    assert.equal(trace.snapshot().returnedTokenMatches, null);
});

test('failed later registration clears previous success and comparison information', async () => {
    let fail = false;
    const trace = new RegistrationTrace();
    trace.savedToken(token('private-push-one'));
    const client = { async request() {
        if (fail) throw Error('private request failure');
        return { push_notification_token: 'private-push-one', os: 'android' };
    } };
    trace.observe(client);
    await client.request(request);
    assert.equal(trace.snapshot().savedTokenMatches, true);
    fail = true;
    await assert.rejects(client.request(request));
    assert.equal(trace.snapshot().savedTokenMatches, null);
    assert.equal(trace.snapshot().returnedOsIsAndroid, null);
    assert.equal(trace.snapshot().requestSucceeded, false);
});

test('parent-side whitelist drops unknown fields and unsafe value types', () => {
    const result = safeReport({ label: 'private-token', returnedTokenMatches: 'private-value',
        token: 'private-token', subscriptionRequestsSucceeded: -1 });
    assert.equal(JSON.stringify(result).includes('private'), false);
    assert.equal(result.label, 'waiting');
    assert.equal(result.returnedTokenMatches, null);
    assert.equal(result.subscriptionRequestsSucceeded, 0);
});
