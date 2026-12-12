import { build } from 'esbuild';
import { checkManifest } from '@iobroker/web-components';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
await build({ entryPoints: ['camera-image','video-archive','live-video'].map(name=>path.join(root, `src-widgets/${name}.mjs`)), outdir: path.join(root, 'admin/webcomponents'), bundle: true, format: 'esm', target: ['es2022'], minify: true, legalComments: 'eof' });
const file = path.join(root, 'io-package.json');
const pkg = JSON.parse(await readFile(file, 'utf8'));
// VIS-2 2.20.8 ignores object entries. Keep the original path format,
// supported by both old and new hosts; validate the separate manifest.
pkg.common.webComponents = ['webcomponents/camera-image.json','webcomponents/video-archive.json','webcomponents/live-video.json'];
for (const name of pkg.common.webComponents) {
    const manifest = JSON.parse(await readFile(path.join(root, 'admin', name), 'utf8'));
    const problem = checkManifest(manifest);
    if (problem) throw Error(JSON.stringify(problem));
}
await writeFile(file, JSON.stringify(pkg, null, 2) + '\n');

await build({entryPoints:[path.join(root,'src-widgets/admin-live.mjs')],outfile:path.join(root,'admin/live-player.js'),bundle:true,format:'iife',target:['es2022'],minify:true});
