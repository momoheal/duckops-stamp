[CmdletBinding()]
param(
    [ValidateSet('zh', 'en')][string]$Locale = 'zh',
    [string]$AppId,
    [string]$DepotId,
    [switch]$ReuseDist,
    [switch]$SkipZip
)

$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'Build the Windows depot on Windows.' }
if (($AppId -or $DepotId) -and ($AppId -notmatch '^[1-9][0-9]*$' -or $DepotId -notmatch '^[1-9][0-9]*$')) {
    throw 'Provide both numeric -AppId and -DepotId, or omit both.'
}

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$shell = Join-Path $repo 'packaging/steam'
$output = Join-Path $repo 'packaging/dist/steam'
$icon = Join-Path $repo 'packaging/assets/duckops.ico'
$artifact = 'DuckOps3D-win32-x64'

$stageArguments = @( (Join-Path $PSScriptRoot 'stage-release-web.mjs'), 'steam', $Locale )
if (-not $ReuseDist) { $stageArguments += '--fresh' }
node @stageArguments
if ($LASTEXITCODE) { throw 'Staging the 3D web build failed.' }

npm --prefix $shell ci --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Electron dependency install failed.' }
npm --prefix $shell run package -- "--out=$output" "--icon=$icon" '--ignore=^/steam-pipe' --overwrite
if ($LASTEXITCODE) { throw 'Electron packaging failed.' }
$exe = Join-Path $output "$artifact/DuckOps3D.exe"
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Expected Windows executable was not produced.' }

$pipe = Join-Path $output 'steam-pipe'
New-Item -ItemType Directory -Force -Path $pipe | Out-Null
foreach ($name in 'app_build.vdf', 'depot_build.vdf') {
    $template = Get-Content -LiteralPath (Join-Path $shell "steam-pipe/$name.in") -Raw
    $suffix = '.in'
    if ($AppId) { $template = $template.Replace('__APP_ID__', $AppId).Replace('__DEPOT_ID__', $DepotId); $suffix = '' }
    [IO.File]::WriteAllText((Join-Path $pipe "$name$suffix"), $template)
}

if (-not $SkipZip) {
    $zip = Join-Path $output "$artifact.zip"
    tar.exe -a -cf $zip -C $output $artifact
    if ($LASTEXITCODE) { throw 'Creating the handoff ZIP failed.' }
    (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
    Write-Output $zip
}
Write-Output $exe
