import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stage = process.argv[2];
if (!['baseline', 'P0', 'P1', 'P2', 'R2', 'rollback', 'fixes'].includes(stage)) throw new Error('Unknown verification stage');
const out = path.join(root, 'docs/art-ui-pass', stage === 'baseline' ? 'before' : stage);
mkdirSync(out, { recursive: true });
const protectedFiles = ['src/game/game.ts', 'src/game/map.ts', 'src/game/data.ts', 'src/game/storage.ts', 'src/game/input.ts', 'src/game/vehicles.ts', 'src/game/projectiles.ts', 'src/App.tsx'];
const hashes = Object.fromEntries(protectedFiles.map(file => [file, createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex')]));
if (stage === 'baseline') {
  const html = readFileSync(path.join(root, 'dist/index.html'));
  const baselinePath = path.join(root, 'docs/art-ui-pass/baseline.json');
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8').replace(/^\uFEFF/, ''));
  Object.assign(baseline, { gzipBytes: gzipSync(html).length, protectedHashes: hashes });
  writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + '\n');
  console.log(JSON.stringify(baseline, null, 2));
} else {
  const checks = [];
  for (const name of ['typecheck', 'build', 'typecheck:minigame']) {
    const log = openSync(path.join(out, name.replace(':', '-') + '.log'), 'w');
    let result;
    try {
      result = spawnSync(`npm run ${name}`, { cwd: root, shell: true, stdio: ['ignore', log, log] });
    } finally {
      closeSync(log);
    }
    checks.push({ command: `npm run ${name}`, exitCode: result.status, error: result.error?.message });
    console.log(`${name}: ${result.status === 0 ? 'PASS' : 'FAIL'}`);
  }
  const html = readFileSync(path.join(root, 'dist/index.html'));
  const baseline = JSON.parse(readFileSync(path.join(root, 'docs/art-ui-pass/baseline.json'), 'utf8'));
  // The debug stash callback already existed when P1 began. Pin its exact starting bytes.
  const preexistingProtectedHashes = ['P1', 'P2', 'R2', 'rollback', 'fixes'].includes(stage)
    ? { 'src/App.tsx': '4dc999a6a2fa6b260fad7b2803f6b3420af5dc266b1a6095fee28545b316599f' }
    : {};
  const expectedHashes = { ...baseline.protectedHashes, ...preexistingProtectedHashes };
  const changedProtectedFiles = protectedFiles.filter(file => expectedHashes[file] !== hashes[file]);
  const unexpectedChanges = changedProtectedFiles.filter(file => stage !== 'fixes' || file !== 'src/game/data.ts');
  const comparison = stage === 'R2' ? JSON.parse(readFileSync(path.join(root, 'docs/art-ui-pass/P2/checks.json'), 'utf8')) : baseline;
  const report = { stage, capturedAt: new Date().toISOString(), checks, buildBytes: html.length, gzipBytes: gzipSync(html).length, baselineBytes: comparison.buildBytes, deltaBytes: html.length - comparison.buildBytes, budgetBytes: stage === 'R2' ? 300000 : 600000, preexistingProtectedHashes, changedProtectedFiles };
  Object.assign(report, { hashes, unexpectedChanges });
  report.passed = checks.every(check => check.exitCode === 0) && report.deltaBytes <= report.budgetBytes && !unexpectedChanges.length;
  writeFileSync(path.join(out, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exitCode = 1;
}
