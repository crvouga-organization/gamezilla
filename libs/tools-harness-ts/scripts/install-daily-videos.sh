#!/usr/bin/env bash
set -euo pipefail

# Keep the running copy independent of temporary worktrees.
app="$HOME/.local/share/gamezilla-shorts"
units="$HOME/.config/systemd/user"
mkdir -p "$app" "$units"
bun_path=$(bun -e 'process.stdout.write(process.execPath)')
sharp=$(bun -e 'import pkg from "./libs/tools-harness-ts/package.json"; process.stdout.write(pkg.devDependencies.sharp)')
bun build libs/tools-harness-ts/scripts/marketing.ts --target=bun --external sharp --outfile "$app/render.mjs"
(cd "$app" && "$bun_path" add --ignore-scripts "sharp@$sharp")

cat >"$units/gamezilla-shorts.service" <<UNIT
[Unit]
Description=Render the daily game videos
[Service]
Type=oneshot
Environment="MARKETING_NAME=${MARKETING_NAME:-Gamezilla}"
Environment=MARKETING_DIR=%h/Videos/Gamezilla
ExecStart="$bun_path" %h/.local/share/gamezilla-shorts/render.mjs --daily
Nice=10
UNIT
cat >"$units/gamezilla-shorts.timer" <<'UNIT'
[Unit]
Description=Daily game videos
[Timer]
OnCalendar=*-*-* 07:00:00 America/Phoenix
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now gamezilla-shorts.timer
systemctl --user start gamezilla-shorts.service
