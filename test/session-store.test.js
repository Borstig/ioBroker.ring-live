'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SessionStore } = require('../lib/session-store');

async function fixture(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-live-test-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'session.json');
    const create = () => new SessionStore(file, value => Buffer.from(value).toString('base64'), value => Buffer.from(value, 'base64').toString());
    return { file, create };
}

test('restart preserves rotated push token, client identity and duplicate history', async t => {
    const { file, create } = await fixture(t);
    const session = create();
    await session.open('original-test-token');
    const identity = session.data.systemId;
    await Promise.all([session.updateToken('rotated-1'), session.updateToken('rotated-2-with-push')]);
    assert.equal(await session.acceptEvent('camera:123'), true);
    const restarted = create();
    assert.equal(await restarted.open('original-test-token'), 'rotated-2-with-push');
    assert.equal(restarted.data.systemId, identity);
    assert.equal(await restarted.acceptEvent('camera:123'), false);
    assert.equal(await restarted.acceptEvent('camera:124'), true);
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    assert.equal((await fs.readFile(file, 'utf8')).includes('rotated-2-with-push'), false);
});

test('explicitly replaced configured token creates a fresh client identity', async t => {
    const { create } = await fixture(t);
    const first = create();
    await first.open('first');
    await first.acceptEvent('old');
    const second = create();
    assert.equal(await second.open('replacement'), 'replacement');
    assert.notEqual(first.data.systemId, second.data.systemId);
    assert.deepEqual(second.data.events, []);
});

test('corrupt session fails instead of silently losing existing push registration', async t => {
    const { file, create } = await fixture(t);
    await fs.writeFile(file, '{broken');
    await assert.rejects(create().open('token'), /cannot be read/);
});

test('duplicate event arriving concurrently is accepted only once', async t => {
    const { create } = await fixture(t);
    const session = create();
    await session.open('token');
    assert.deepEqual(await Promise.all([session.acceptEvent('same'), session.acceptEvent('same')]), [true, false]);
});

test('motion traffic cannot evict remembered doorbell IDs and both histories survive restart', async t => {
    const { create } = await fixture(t);
    const first = create();
    await first.open('same-config');
    await first.acceptEvent('retained-press');
    for (let i = 0; i < 130; i++) await first.acceptEvent(`motion-${i}`, 'motion');
    const restarted = create();
    await restarted.open('same-config');
    assert.equal(await restarted.acceptEvent('retained-press'), false);
    assert.equal(await restarted.acceptEvent('motion-129', 'motion'), false);
    assert.equal(restarted.data.motionEvents.length, 128);
    assert.equal(restarted.data.events.length, 1);
});
