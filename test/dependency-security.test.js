'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const ringRequire = createRequire(require.resolve('@tsightler/ring-client-api'));
const rtcRequire = createRequire(ringRequire.resolve('werift'));
const ip = rtcRequire('ip');

test('Ring WebRTC resolves the security fork and preserves address conversion used by STUN', () => {
    assert.equal(rtcRequire('ip/package.json').name, '@eggjs/ip');
    const attributes = rtcRequire(path.resolve(path.dirname(ringRequire.resolve('werift')), '../../ice/src/stun/attributes.js'));
    const transaction = Buffer.from('0102030405060708090a0b0c', 'hex');
    for (const address of ['192.0.2.23', '2001:db8::1234', '::ffff:192.0.2.23']) {
        const bytes = ip.toBuffer(address);
        assert.deepEqual(ip.toBuffer(ip.toString(bytes)), bytes);
        const wire = attributes.packXorAddress([address, 54321], transaction);
        const [decoded, port] = attributes.unpackXorAddress(wire, transaction);
        assert.deepEqual(ip.toBuffer(decoded), bytes);
        assert.equal(port, 54321);
    }
    assert.equal(ip.isLoopback('127.0.0.1'), true);
    assert.equal(ip.isLoopback('::1'), true);
    assert.equal(ip.isLoopback('192.0.2.23'), false);
});

test('security fork rejects or classifies advisory examples as non-public', () => {
    for (const address of ['127.1', '01200034567', '012.1.2.3', '000:0:0000::01', '::fFFf:127.0.0.1']) {
        let publicAddress = false;
        try { publicAddress = ip.isPublic(address); } catch { /* strict rejection is safe */ }
        assert.equal(publicAddress, false, address);
    }
    assert.equal(ip.isPublic('8.8.8.8'), true);
});

// Synthetic archives only: no host files or credentials are read.
function archive(entries) {
    const result = [];
    for (const { name, type = '0', link = '', content = '' } of entries) {
        const data = Buffer.from(content), header = Buffer.alloc(512);
        header.write(name, 0, 100); header.write('0000644\0', 100); header.write('0000000\0', 108); header.write('0000000\0', 116);
        header.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
        header.write('00000000000\0', 136); header.fill(32, 148, 156);
        header.write(type, 156); header.write(link, 157, 100); header.write('ustar\0', 257); header.write('00', 263);
        const checksum = header.reduce((sum, n) => sum + n, 0);
        header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148);
        result.push(header, data, Buffer.alloc((512 - data.length % 512) % 512));
    }
    return Buffer.concat([...result, Buffer.alloc(1024)]);
}

test('FFmpeg archive extractor supports installer options and contains symlink escapes', async t => {
    const cameraRequire = createRequire(ringRequire.resolve('@homebridge/camera-utils'));
    const ffmpegRequire = createRequire(cameraRequire.resolve('ffmpeg-for-homebridge'));
    const tar = ffmpegRequire('tar');
    assert.equal(ffmpegRequire('tar/package.json').version, '8.1.2');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ring-extractor-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const destination = path.join(root, 'extract'); await fs.mkdir(destination);
    const file = path.join(root, 'valid.tar');
    await fs.writeFile(file, archive([{ name: 'usr/local/bin/ffmpeg', content: 'synthetic executable' }]));
    await tar.x({ C: destination, file, strip: 3 });
    assert.equal(await fs.readFile(path.join(destination, 'ffmpeg'), 'utf8'), 'synthetic executable');
    const attack = path.join(root, 'attack.tar');
    await fs.mkdir(path.join(root, 'outside'));
    await fs.writeFile(attack, archive([
        { name: 'base/', type: '5' },
        { name: 'base/up', type: '2', link: '..' },
        { name: 'escape', type: '2', link: 'base/up/../outside' },
        { name: 'escape/escaped.txt', content: 'must not escape' },
    ]));
    try { await tar.x({ C: destination, file: attack, onwarn() {} }); }
    catch (error) { assert.match(String(error.code), /TAR|ENOENT|ELOOP/); }
    await assert.rejects(fs.access(path.join(root, 'outside/escaped.txt')), { code: 'ENOENT' });
});
