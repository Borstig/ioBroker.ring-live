'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const version = require('../package.json').version;
const archive = path.resolve(process.argv[2] || `iobroker.ring-live-${version}.tgz`);
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ring-live-install-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = args => execFileSync(npm, args, { cwd: temporary, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
try {
    fs.writeFileSync(path.join(temporary, 'package.json'), JSON.stringify({ name: 'ring-live-package-check', version: '1.0.0', private: true }));
    run(['install', archive, '--no-audit', '--no-fund']);
    const installed = path.join(temporary, 'node_modules/iobroker.ring-live');
    const req = createRequire(path.join(installed, 'main.js'));
    const ring = createRequire(req.resolve('@tsightler/ring-client-api'));
    const rtc = createRequire(ring.resolve('werift'));
    assert.equal(rtc('ip/package.json').name, '@eggjs/ip');
    assert.equal(rtc('ip/package.json').version, '2.1.0');
    const camera = createRequire(ring.resolve('@homebridge/camera-utils'));
    const ffmpeg = createRequire(camera.resolve('ffmpeg-for-homebridge'));
    assert.equal(ffmpeg('tar/package.json').version, '8.1.2');
    run(['ls', 'tar', 'ip', '--all']);
    const audit = JSON.parse(run(['audit', '--omit=dev', '--json']));
    assert.equal(audit.metadata.vulnerabilities.total, 0);
    // Run from the installed package directory: Node's test discovery otherwise
    // excludes paths below node_modules and can report a misleading zero tests.
    const output = run(['--prefix', installed, 'test']);
    const expected = fs.readdirSync(path.join(installed, 'test')).filter(name => name.endsWith('.test.js'));
    assert.ok(expected.length >= 19);
    const count = /(?:# |ℹ )tests (\d+)/.exec(output);
    assert.ok(count && Number(count[1]) >= 101, 'Expected full test suite, not a zero-test discovery');
    console.log('Independent package installation: corrected tree, zero audit findings, full test suite passed.');
} finally {
    fs.rmSync(temporary, { recursive: true, force: true });
}
