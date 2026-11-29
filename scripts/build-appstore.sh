#!/usr/bin/env bash
set -euo pipefail

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-simulator}"
locale="${2:-en}"
case "$mode" in simulator|archive) ;; *) echo 'Usage: scripts/build-appstore.sh [simulator|archive] [en|zh]' >&2; exit 2;; esac
case "$locale" in en|zh) ;; *) echo 'Language must be en or zh.' >&2; exit 2;; esac
if [[ "$(uname -s)" != "Darwin" ]] || ! command -v xcodebuild >/dev/null; then
  echo 'A macOS host with Xcode is required. On Windows run node scripts/prepare-appstore.mjs to prepare the project.' >&2
  exit 2
fi
xcodebuild -version
if [[ "$mode" == archive ]]; then
  : "${APPLE_TEAM_ID:?Set APPLE_TEAM_ID to the distribution team identifier.}"
  : "${APP_BUILD_NUMBER:?Set APP_BUILD_NUMBER to an unused build number for this version.}"
  [[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || { echo 'Invalid APPLE_TEAM_ID.' >&2; exit 2; }
  [[ "$APP_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || { echo 'APP_BUILD_NUMBER must be a positive integer.' >&2; exit 2; }
fi
version="${APP_VERSION:-0.1.0}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'APP_VERSION must be major.minor.patch.' >&2; exit 2; }

node "$repo/scripts/prepare-appstore.mjs" "$locale"
apple="$repo/packaging/apple"
npm --prefix "$apple" run sync:ios
out="$repo/packaging/dist/apple"
mkdir -p "$out"
project="$apple/ios/App/App.xcodeproj"
if [[ "$mode" == simulator ]]; then
  xcodebuild -project "$project" -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$out/DerivedData" CODE_SIGNING_ALLOWED=NO build
  echo "Simulator app: $out/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
else
  archive="$out/DuckOps3D-$APP_BUILD_NUMBER.xcarchive"
  exportPath="$out/export-$APP_BUILD_NUMBER"
  xcodebuild -project "$project" -scheme App -configuration Release -destination 'generic/platform=iOS' \
    -archivePath "$archive" -allowProvisioningUpdates \
    "DEVELOPMENT_TEAM=$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic \
    "MARKETING_VERSION=$version" "CURRENT_PROJECT_VERSION=$APP_BUILD_NUMBER" archive

  options="$out/ExportOptions-$APP_BUILD_NUMBER.plist"
  cat > "$options" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>export</string>
<key>signingStyle</key><string>automatic</string>
<key>teamID</key><string>$APPLE_TEAM_ID</string>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
EOF
  xcodebuild -exportArchive -archivePath "$archive" -exportPath "$exportPath" \
    -exportOptionsPlist "$options" -allowProvisioningUpdates
  echo "App Store export: $exportPath"
fi
