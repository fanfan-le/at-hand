#!/bin/bash
# This self-issued identity has no Apple trust chain. Pin the exact signing certificate.
set -euo pipefail
pin=$(cat "$(dirname "$0")/community-cert.sha256")
[[ "$pin" =~ ^[0-9a-f]{64}$ ]]
cert=$(mktemp)
trap 'rm -f "$cert"' EXIT
security find-certificate -c 'At Hand Community Signing' -p > "$cert"
openssl x509 -in "$cert" -checkend 0 -noout >/dev/null
actual=$(openssl x509 -in "$cert" -outform der | shasum -a 256 | awk '{print $1}')
[[ "$actual" == "$pin" ]] || { echo "Unexpected community signing certificate" >&2; exit 1; }
# codesign selects identities by the SHA-1 fingerprint, independently of the SHA-256 pin.
fingerprint=$(openssl x509 -in "$cert" -noout -fingerprint -sha1 | cut -d= -f2 | tr -d :)
[[ "$fingerprint" =~ ^[A-F0-9]{40}$ ]]
echo "APPLE_SIGNING_IDENTITY=$fingerprint"
