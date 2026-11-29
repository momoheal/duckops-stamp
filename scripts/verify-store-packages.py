#!/usr/bin/env python3
"""Verify the local Steam depot and iOS handoff archive without store credentials."""

from hashlib import file_digest, sha256
from pathlib import Path, PurePosixPath
from plistlib import loads
import re
import struct
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'packaging' / 'dist'
WINDOWS = 'DuckOps3D-win32-x64'


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def digest(path):
    with path.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()


def files_in(package):
    corrupt = package.testzip()
    require(corrupt is None, f'{package.filename}: corrupt entry {corrupt}')
    names = [entry.filename for entry in package.infolist() if not entry.is_dir()]
    require(len(names) == len(set(names)), f'{package.filename}: duplicate entries')
    for name in names:
        parts = PurePosixPath(name).parts
        require(not name.startswith('/') and '\\' not in name and ':' not in name and '..' not in parts,
                f'{package.filename}: unexpected archive path {name}')
        require(PurePosixPath(name).suffix.lower() not in {'.p12', '.p8', '.mobileprovision', '.provisionprofile'}
                and 'xcuserdata' not in parts and not any(part.startswith('.env') for part in parts),
                f'{package.filename}: unexpected private configuration {name}')
    return set(names)


def verify_steam():
    steam = DIST / 'steam'
    archive = steam / f'{WINDOWS}.zip'
    checksum = digest(archive)
    require(checksum == archive.with_suffix('.zip.sha256').read_text().strip().lower(),
            'Steam ZIP checksum mismatch')
    expected = {'DuckOps3D.exe', 'LICENSE', 'LICENSES.chromium.html', 'resources/app.asar'}
    with ZipFile(archive) as package:
        names = files_in(package)
        require({f'{WINDOWS}/{name}' for name in expected} <= names,
                'Steam ZIP is missing the executable, runtime, or license')
        require(all(name.startswith(f'{WINDOWS}/') and PurePosixPath(name).name.lower() != 'steam_appid.txt'
                    for name in names), 'Steam ZIP contains a file outside the depot or a test AppID')
        with package.open(f'{WINDOWS}/DuckOps3D.exe') as executable:
            header = executable.read(64)
            executable.seek(struct.unpack_from('<I', header, 60)[0])
            require(header.startswith(b'MZ') and executable.read(6) == b'PE\0\0\x64\x86',
                    'Steam executable is not Windows x64')

    pipe = steam / 'steam-pipe'
    for name in ('app_build.vdf', 'depot_build.vdf'):
        path = pipe / name
        if not path.exists():
            path = pipe / f'{name}.in'
        config = path.read_text(encoding='utf-8')
        if name == 'app_build.vdf':
            content_root = re.search(r'"ContentRoot"\s+"([^"]+)"', config)
            require(content_root and (pipe / content_root[1]).resolve() == (steam / WINDOWS).resolve(),
                    'SteamPipe ContentRoot must point to the built depot')
            require(re.search(r'"Preview"\s+"1"', config) and not re.search(r'"SetLive"', config, re.I),
                    'SteamPipe handoff must use Preview without SetLive')
        else:
            require('"steam_appid.txt"' in config, 'SteamPipe depot must exclude the local test AppID')

    print(f'{archive.name}: {archive.stat().st_size} bytes, SHA-256 {checksum}')


def verify_apple():
    archive = DIST / 'apple' / 'DuckOps3D-iOS-source.zip'
    app = 'ios/App/App/'
    with ZipFile(archive) as package:
        names = files_in(package)
        require({'ios/App/App.xcodeproj/project.pbxproj', 'ios/App/CapApp-SPM/Package.swift',
                 app + 'public/index.html', app + 'public/GAME-LICENSE.txt', app + 'Info.plist'} <= names,
                'iOS ZIP is missing the project, configuration, or game assets')
        html = package.read(app + 'public/index.html')
        require(b'<script type="module"' in html and len(html) >= 100_000,
                'iOS web payload is not the built 3D single file')
        staged = ROOT / 'packaging/apple/dist/index.html'
        if staged.is_file():
            require(html == staged.read_bytes(), 'iOS ZIP and current staged web assets differ')
        require(package.read(app + 'public/GAME-LICENSE.txt') == (ROOT / 'three-game/LICENSE').read_bytes(),
                'iOS ZIP game license does not match the source license')
        require('arm64' in loads(package.read(app + 'Info.plist')).get('UIRequiredDeviceCapabilities', []),
                'Expected the current arm64 iOS project')
        print(f'iOS web payload: {len(html)} bytes, SHA-256 {sha256(html).hexdigest()}')

    print(f'{archive.name}: {archive.stat().st_size} bytes, SHA-256 {digest(archive)}')


if __name__ == '__main__':
    verify_steam()
    verify_apple()
