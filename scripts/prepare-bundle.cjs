'use strict';
// npm ignores a dependency's overrides in a consuming project. Bundle only the
// two affected branches, with corrected dependency declarations, so installation
// cannot silently restore the vulnerable versions. No runtime source is changed.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
for (const [name, dependency, expected, replacement] of [
    ['werift', 'ip', '^2.0.1', 'npm:@eggjs/ip@2.1.0'],
    ['ffmpeg-for-homebridge', 'tar', '^7.5.12', '8.1.2'],
]) {
    const entry = require.resolve(name);
    let root = path.dirname(entry);
    while (!fs.existsSync(path.join(root, 'package.json'))) {
        const parent = path.dirname(root);
        if (parent === root) throw Error('Package root missing');
        root = parent;
    }
    const filename = path.join(root, 'package.json');
    const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (data.name !== name || ![expected, replacement].includes(data.dependencies[dependency])) throw Error('Unexpected dependency declaration');
    const req = createRequire(filename);
    const actual = req(dependency + '/package.json');
    if (dependency === 'ip' ? actual.name !== '@eggjs/ip' || actual.version !== '2.1.0' : actual.version !== replacement) throw Error('Security dependency not installed');
    data.dependencies[dependency] = replacement;
    fs.writeFileSync(filename, JSON.stringify(data, null, 2) + '\n');
}
// Downloaded FFmpeg binaries and installer caches belong to the build host,
// never to a portable adapter package. Restore them after npm finishes packing.
const os = require('node:os');
const marker = path.join(__dirname, '../.pack-restore.json');
if (fs.existsSync(marker)) throw Error('Previous pack cleanup pending: run node scripts/restore-bundle.cjs');
const ffmpegRoot = path.dirname(require.resolve('ffmpeg-for-homebridge'));
const saved = [];
let temporary;
try {
    for (const name of ['ffmpeg', 'ffmpeg.exe', '.build']) {
        const source = path.join(ffmpegRoot, name);
        if (!fs.existsSync(source)) continue;
        temporary ||= fs.mkdtempSync(path.join(os.tmpdir(), 'ring-live-pack-'));
        const destination = path.join(temporary, name);
        fs.renameSync(source, destination); saved.push({ source, destination });
    }
    fs.writeFileSync(marker, JSON.stringify({ temporary, saved }), { mode: 0o600 });
} catch (error) {
    for (const item of saved.reverse()) fs.renameSync(item.destination, item.source);
    if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
    throw error;
}
