import { existsSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const locale = args.find((arg) => !arg.startsWith('--')) ?? 'en';
if (!['zh', 'en'].includes(locale) || args.some((arg) => ![locale, '--reuse-dist', '--source-zip'].includes(arg)) || new Set(args).size !== args.length) {
  throw new Error('Usage: node scripts/prepare-appstore.mjs [zh|en] [--reuse-dist] [--source-zip]');
}

const root = new URL('../', import.meta.url);
const apple = new URL('packaging/apple/', root);
const npm = (command, cwd) => {
  // The command strings are fixed. Paths are passed as cwd, including on Windows.
  const child = spawnSync(command, { cwd: fileURLToPath(cwd), stdio: 'inherit', shell: true });
  if (child.error || child.status !== 0) throw child.error ?? new Error(`${command} exited with ${child.status}`);
};

const stageArgs = [fileURLToPath(new URL('scripts/stage-release-web.mjs', root)), 'apple', locale];
if (!args.includes('--reuse-dist')) stageArgs.push('--fresh');
const stage = spawnSync(process.execPath, stageArgs, { stdio: 'inherit' });
if (stage.error || stage.status !== 0) throw stage.error ?? new Error('Apple web staging failed');
copyFileSync(new URL('three-game/LICENSE', root), new URL('dist/GAME-LICENSE.txt', apple));
npm('npm ci --no-audit --no-fund', apple);
if (!existsSync(new URL('ios/App/App.xcodeproj/project.pbxproj', apple))) {
  npm('npm run init:ios', apple);
}
npm('npm run copy:ios', apple);
const iconSet = new URL('ios/App/App/Assets.xcassets/AppIcon.appiconset/', apple);
const { images } = JSON.parse(readFileSync(new URL('Contents.json', iconSet), 'utf8'));
const master = images.find(({ size, filename }) => size === '1024x1024' && filename);
if (!master) throw new Error('Expected a 1024×1024 iOS app icon slot.');
copyFileSync(new URL('docs/appstore/app-icon-1024.png', root), new URL(master.filename, iconSet));
console.log('Prepared:', fileURLToPath(new URL('ios/App/App.xcodeproj', apple)));

if (args.includes('--source-zip')) {
  const output = new URL('packaging/dist/apple/', root);
  mkdirSync(output, { recursive: true });
  const zip = fileURLToPath(new URL('DuckOps3D-iOS-source.zip', output));
  const archive = spawnSync(process.platform === 'win32' ? 'tar.exe' : 'tar', [
    '--format', 'zip', '-cf', zip,
    '--exclude=xcuserdata', '--exclude=.DS_Store', '--exclude=*.mobileprovision',
    'ios',
  ], { cwd: fileURLToPath(apple), stdio: 'inherit' });
  if (archive.error || archive.status !== 0) throw archive.error ?? new Error('Creating the iOS handoff ZIP failed');
  console.log('Source ZIP:', zip);
}
