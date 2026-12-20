#!/bin/bash
# Keep the volume root free of build-host Finder metadata. Finder supplies its own view.
set -euo pipefail
app=${1:?Expected a built .app}
out=${2:?Expected the output .dmg path}
[[ "$app" == *.app && -d "$app" && ! -L "$app" && "$out" == *.dmg ]]
name=$(basename "$app")
codesign --verify --deep --strict "$app"
# Changing the display name must not change the privacy identity. Verify the
# signed bundle itself, not just the identity selected by the build runner.
identity=io.github.fanfanle.flashfind
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" == "$identity" ]]
mkdir -p "$(dirname "$out")"
tmp=$(mktemp -d "$(dirname "$out")/.at-hand.XXXXXXXX")
mounted=false
cleanup() {
  if $mounted; then hdiutil detach "$tmp/check" -quiet || return 1; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mode=${MACOS_SIGNING_MODE:-developer-id}
if [[ "$mode" == community ]]; then
  [[ "${APPLE_SIGNING_IDENTITY:-}" =~ ^[A-F0-9]{40}$ ]] || exit 1
  codesign -d --extract-certificates="$tmp/leaf" "$app"
  actual=$(shasum -a 256 "$tmp/leaf0" | awk '{print $1}')
  [[ "$actual" == "$(cat "$(dirname "$0")/community-cert.sha256")" ]] || {
    echo "The app is not signed by the pinned community certificate" >&2; exit 1;
  }
  codesign --verify --strict -R="identifier \"$identity\" and certificate leaf = H\"$APPLE_SIGNING_IDENTITY\"" "$app"
  requirement=$(codesign -d -r- "$app" 2>&1 | sed -n 's/^designated => //p')
  expected="identifier \"$identity\" and certificate root = H\"$(echo "$APPLE_SIGNING_IDENTITY" | tr A-F a-f)\""
  [[ "$requirement" == "$expected" || "$requirement" == "${expected/root/leaf}" ]] || {
    echo "Unstable designated requirement" >&2; exit 1;
  }
elif [[ "$mode" != developer-id ]]; then
  echo "Unrecognized macOS signing mode" >&2; exit 1
elif [[ -n "${APPLE_SIGNING_IDENTITY:-}" && "$APPLE_SIGNING_IDENTITY" != "-" ]]; then
  [[ "${APPLE_TEAM_ID:-}" =~ ^[A-Z0-9]{10}$ ]] || { echo "Invalid Apple team ID" >&2; exit 1; }
  codesign --verify --strict -R="anchor apple generic and identifier \"$identity\" and certificate leaf[subject.OU] = \"$APPLE_TEAM_ID\" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists" "$app"
  if codesign -d -r- "$app" 2>&1 | grep -q 'designated => .*cdhash'; then
    echo "The designated requirement is specific to this build" >&2
    exit 1
  fi
else
  if [[ "${REQUIRE_MACOS_SIGNING:-}" == 1 ]]; then
    echo "A Developer ID Application signature is required for release." >&2
    exit 1
  fi
  echo "Temporary macOS signature. Privacy permissions may need to be granted again after updates." >&2
fi

if [[ "${REQUIRE_MACOS_SIGNING:-}" == 1 ]]; then
  [[ -s "$app.tar.gz" && -s "$app.tar.gz.sig" ]]
  mkdir "$tmp/updater"
  tar -xzf "$app.tar.gz" -C "$tmp/updater"
  codesign --verify --deep --strict "$tmp/updater/$name"
  diff -qr "$app" "$tmp/updater/$name"
fi

mkdir "$tmp/root" "$tmp/check"
ditto "$app" "$tmp/root/$name"
ln -s /Applications "$tmp/root/Applications"
image="$tmp/installer.dmg"
hdiutil create -quiet -fs APFS -volname '安装手边' -format UDZO -srcfolder "$tmp/root" "$image"

if [[ "$mode" == community ]]; then
  codesign --sign "$APPLE_SIGNING_IDENTITY" --timestamp=none "$image"
  codesign --verify --strict -R="certificate leaf = H\"$APPLE_SIGNING_IDENTITY\"" "$image"
elif [[ -n "${APPLE_SIGNING_IDENTITY:-}" && "$APPLE_SIGNING_IDENTITY" != "-" ]]; then
  # Tauri signs, notarizes and staples the app before generating the signed updater archive.
  xcrun stapler validate "$app"
  spctl --assess --type execute "$app"
  codesign --sign "$APPLE_SIGNING_IDENTITY" --timestamp "$image"
  xcrun notarytool submit "$image" --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" \
    --team-id "$APPLE_TEAM_ID" --wait --timeout 30m
  xcrun stapler staple "$image"
  xcrun stapler validate "$image"
  spctl --assess --type open --context context:primary-signature "$image"
fi

hdiutil verify -quiet "$image"
hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$tmp/check" "$image"
mounted=true
[[ "$(readlink "$tmp/check/Applications")" == /Applications ]]
[[ ! -e "$tmp/check/.DS_Store" && ! -L "$tmp/check/$name" ]]
codesign --verify --deep --strict "$tmp/check/$name"
diff -qr "$app" "$tmp/check/$name"
hdiutil detach -quiet "$tmp/check"
mounted=false
mv -f "$image" "$out"
printf 'Verified APFS installer: %s\n' "$out"
