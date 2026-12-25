#!/usr/bin/env bash
bundle=$(awk '/^PRODUCT_BUNDLE_IDENTIFIER = / {print $3}' Mobile.xcconfig)
scheme=$(awk '/^MOBILE_AUTH_SCHEME = / {print $3}' Mobile.xcconfig)
container=$(xcrun simctl get_app_container "$device" "$bundle" data)
installed=$(xcrun simctl get_app_container "$device" "$bundle" app)
api=$(plutil -extract MobileAPIHost raw "$installed/Info.plist")
if [[ "$api" != "127.0.0.1:18443" ]]; then
  echo "::error::Installed app does not target the OAuth emulator"
  exit 1
fi
seeded=false
for db in "$container/Library/Application Support/sqlite/"*.sqlite3; do
  if [[ -f "$db" && -n "$(sqlite3 "$db" "SELECT name FROM sqlite_master WHERE name='client_config'")" ]]; then
    sqlite3 "$db" "INSERT OR REPLACE INTO client_config (id, value, created_at, updated_at)
      VALUES ('google_enabled', 'true', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);"
    seeded=true
  fi
done
if [[ "$seeded" != true ]]; then
  echo "::error::No simulator client_config table found"
  exit 1
fi

tls=$(mktemp -d)
openssl="$(brew --prefix openssl@3)/bin/openssl"
"$openssl" req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Simulator OAuth CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -keyout "$tls/ca.key" -out "$tls/ca.pem"
"$openssl" req -new -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' -keyout "$tls/key" -out "$tls/csr"
printf 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > "$tls/ext"
"$openssl" x509 -req -days 1 -in "$tls/csr" -CA "$tls/ca.pem" -CAkey "$tls/ca.key" \
  -CAcreateserial -extfile "$tls/ext" -out "$tls/cert"
xcrun simctl keychain "$device" add-root-cert "$tls/ca.pem"
bun "$GITHUB_WORKSPACE/platform/sign-in/sign-in-inhouse-harness/tests/ios-oauth-server.ts" "$scheme" "$tls/cert" "$tls/key" </dev/null >>"$RUNNER_TEMP/ios-oauth-server.log" 2>&1 &
oauth_pid=$!
trap 'kill "$oauth_pid" 2>/dev/null || true' EXIT
curl --retry 5 --retry-connrefused -fsS --cacert "$tls/ca.pem" https://127.0.0.1:18443/api/health | jq -e '.status == "ok"'
