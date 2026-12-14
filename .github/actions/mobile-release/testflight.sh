#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${APPLE_TEAM_ID:?}" "${IOS_APP_STORE_PROFILE_B64:?}" "${IOS_DISTRIBUTION_P12_B64:?}" "${IOS_P12_PASSWORD:?}"
dir=$(mktemp -d "$RUNNER_TEMP/apple-signing.XXXXXX")
chain="$dir/signing.keychain-db"
old_chain=$(security default-keychain -d user | tr -d '" ')
trap 'security default-keychain -d user -s "$old_chain"; security delete-keychain "$chain" || true; rm -rf "$dir"' EXIT
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$chain"
security set-keychain-settings -lut 1800 "$chain"
security unlock-keychain -p "$password" "$chain"
security list-keychains -d user -s "$chain" "$old_chain"
security default-keychain -d user -s "$chain"
printf '%s' "$IOS_DISTRIBUTION_P12_B64" | base64 -D > "$dir/distribution.p12"
security import "$dir/distribution.p12" -k "$chain" -P "$IOS_P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$chain" >/dev/null
printf '%s' "$IOS_APP_STORE_PROFILE_B64" | base64 -D > "$dir/profile.mobileprovision"
security cms -D -i "$dir/profile.mobileprovision" > "$dir/profile.plist"
uuid=$(plutil -extract UUID raw "$dir/profile.plist")
[[ "$uuid" =~ ^[A-Fa-f0-9-]{36}$ ]]
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
cp "$dir/profile.mobileprovision" "$profiles/$uuid.mobileprovision"
project=apps/product-client-ts/ios/App/App.xcodeproj
config="$(dirname "$project")/Mobile.xcconfig"
bundle=$(awk '/^PRODUCT_BUNDLE_IDENTIFIER = / {print $3}' "$config")
[[ "$bundle" =~ ^[A-Za-z0-9.-]+$ ]]
printf '\nPROVISIONING_PROFILE_SPECIFIER = %s\n' "$uuid" >> "$config"
xcodebuild -quiet -project "$project" -scheme mobile -configuration Release -destination 'generic/platform=iOS' -archivePath "$dir/App.xcarchive" CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Apple Distribution" "DEVELOPMENT_TEAM=$APPLE_TEAM_ID" archive
plist="$dir/export.plist"
plutil -create xml1 "$plist"
plutil -insert method -string app-store-connect "$plist"
plutil -insert teamID -string "$APPLE_TEAM_ID" "$plist"
plutil -insert signingStyle -string manual "$plist"
plutil -insert signingCertificate -string "Apple Distribution" "$plist"
plutil -insert provisioningProfiles -json "{\"$bundle\":\"$uuid\"}" "$plist"
plutil -insert testFlightInternalTestingOnly -bool YES "$plist"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$plist"
xcodebuild -quiet -exportArchive -archivePath "$dir/App.xcarchive" -exportPath "$RUNNER_TEMP/testflight" -exportOptionsPlist "$plist"
