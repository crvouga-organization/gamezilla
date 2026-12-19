# Product monorepo

Source available, not open source. © 2026 Chris Vouga. All rights reserved.
[License](LICENSE) · [Notices](THIRD_PARTY_NOTICES.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

`bun install` · `bun dev` · `bun verify` · `bun run tools --help`

T3 Code → Localhost → Tools

Play on any phone | iPhone beta · open your invite after installing
---|---
![Play](.github/assets/phone.png) | ![TestFlight](.github/assets/testflight.png)

## Social videos

After `bun install`, run `bun run marketing` with FFmpeg on your PATH.
Each run saves one 10-second vertical Numberlink challenge with sound to
`dist/marketing/`. Set `MARKETING_NAME` to override the configured brand.
Keep previous clips there to skip repeats across the 64 puzzles. Nothing is posted automatically.

Run `bun run marketing:daily` for one challenge per game in a dated subfolder.
The date follows Phoenix time. Reruns skip completed clips. Puzzles rotate and can recur.
Use `MARKETING_DIR` to change the output root.

On Linux with systemd, run `bash libs/tools-harness-ts/scripts/install-daily-videos.sh`
to install or refresh the standalone renderer and generate today's batch. The user timer
runs at 7 a.m. Phoenix time and saves to `~/Videos/Gamezilla/YYYY-MM-DD/`.
Reinstall after renderer changes. Stop with `systemctl --user disable --now gamezilla-shorts.timer`.

Daily publishing is disabled. The Upload-Post client is isolated from the renderer
pending [end-to-end emulator coverage](https://github.com/crvouga-organization/emulates/issues/1292).
