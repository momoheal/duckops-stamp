import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [target, locale = 'zh', mode] = process.argv.slice(2);
if (!['steam', 'apple'].includes(target) || !['zh', 'en'].includes(locale) || (mode && mode !== '--fresh')) {
  throw new Error('Usage: node scripts/stage-release-web.mjs {steam|apple} [zh|en] [--fresh]');
}

const root = new URL('../', import.meta.url);
const dist = locale === 'en' ? 'dist-en' : 'dist';

function buildSnapshot() {
  const tempRoot = realpathSync(tmpdir());
  const work = mkdtempSync(join(tempRoot, 'duckops-release-'));
  const game = join(work, 'three-game');
  try {
    mkdirSync(game);
    for (const entry of ['src', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json']) {
      cpSync(fileURLToPath(new URL(`three-game/${entry}`, root)), join(game, entry), { recursive: true });
    }
    const privacy = 'docs/release/taptap-privacy/index.html';
    mkdirSync(dirname(join(work, privacy)), { recursive: true });
    copyFileSync(new URL(privacy, root), join(work, privacy));
    for (const command of ['npm ci --no-audit --no-fund', locale === 'en' ? 'npm run build:en' : 'npm run build']) {
      const child = spawnSync(command, { cwd: game, shell: true, stdio: 'inherit' });
      if (child.error || child.status !== 0) throw child.error ?? new Error(`${command} exited with ${child.status}`);
    }
    return readFileSync(join(game, dist, 'index.html'));
  } finally {
    if (realpathSync(work) === work && dirname(work) === tempRoot) rmSync(work, { recursive: true, force: true, maxRetries: 4 });
  }
}

const html = mode === '--fresh' ? buildSnapshot() : readFileSync(new URL(`three-game/${dist}/index.html`, root));
if (!/<script type="module"[^>]*>/.test(html.toString('utf8')) || html.length < 100_000) {
  throw new Error('Expected a compiled 3D single-file HTML bundle.');
}

const destination = new URL(target === 'steam' ? 'packaging/steam/web/' : 'packaging/apple/dist/', root);
mkdirSync(destination, { recursive: true });
writeFileSync(new URL('index.html', destination), html);
if (target === 'steam') {
  copyFileSync(new URL('packaging/assets/steam-icon-512.png', root), new URL('icon.png', destination));
  copyFileSync(new URL('three-game/LICENSE', root), new URL('../GAME-LICENSE.txt', destination));
}
const hash = createHash('sha256').update(html).digest('hex');
console.log(`${target}/${locale}: staged ${html.length} bytes, SHA-256 ${hash}`);
