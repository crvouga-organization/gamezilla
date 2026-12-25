#!/usr/bin/env bash
set -euo pipefail

identity=./product/brand/product-identity-shared/src/product-identity.ts
namespace=$(bun -e "import { NAMESPACE } from '$identity'; process.stdout.write(NAMESPACE)")
brand=$(bun -e "import { PRODUCT } from '$identity'; process.stdout.write(PRODUCT.brand.shortName)")
unit="$namespace-shorts"
app="$HOME/.local/share/$unit"
units="$HOME/.config/systemd/user"
mkdir -p "$app" "$units"
bun_path=$(bun -e 'process.stdout.write(process.execPath)')
sharp=$(bun -e 'import pkg from "./product/game-catalog/game-plugins-harness/package.json"; process.stdout.write(pkg.devDependencies.sharp)')
cp product/game-catalog/game-plugins-harness/scripts/marketing.svg "$app/"
bun build product/game-catalog/game-plugins-harness/scripts/marketing.ts --target=bun --external sharp --outfile "$app/render.mjs"
(cd "$app" && "$bun_path" add --ignore-scripts "sharp@$sharp")

cat >"$units/$unit.service" <<UNIT
[Unit]
Description=Render the daily game videos
[Service]
Type=oneshot
Environment="MARKETING_NAME=${MARKETING_NAME:-$brand}"
Environment=MARKETING_DIR="%h/Videos/$brand"
ExecStart="$bun_path" %h/.local/share/$unit/render.mjs --daily
Nice=10
UNIT
cat >"$units/$unit.timer" <<'UNIT'
[Unit]
Description=Daily game videos
[Timer]
OnCalendar=*-*-* 07:00:00 America/Phoenix
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now "$unit.timer"
systemctl --user start "$unit.service"
