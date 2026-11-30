import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from '../../three-game/node_modules/esbuild/lib/main.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = resolve(root, 'dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await esbuild.build({
  entryPoints: [resolve(root, 'src/game.js')],
  outfile: resolve(out, 'game.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  sourcemap: false,
  legalComments: 'none',
  alias: { three: resolve(root, 'node_modules/three') },
  logLevel: 'info',
});
await Promise.all(['game.json', 'project.config.json'].map((file) => cp(resolve(root, file), resolve(out, file))));
console.log(`Tap mini-game payload built at ${out}`);
