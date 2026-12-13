# Product monorepo

> **Source available, not open source.** Copyright © 2026 Chris Vouga. All
> rights reserved. See [`LICENSE`](LICENSE), [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md),
> [`CONTRIBUTING.md`](CONTRIBUTING.md), and [`SECURITY.md`](SECURITY.md).

Executable product specifications live in `specs/`. Commands live in `package.json`, `turbo.json`, and `mise.toml`.

```sh
bun install
bun dev
bun verify
```

## iPhone testing

From the repository root, run `bun run mobile:setup --ios` in an interactive terminal with GitHub CLI and OpenSSL installed. The wizard checks the GitHub login and prompts for an [App Store Connect team key](https://appstoreconnect.apple.com/access/integrations/api). It can read the downloaded key directly or accept hidden base64 input from another computer.

The wizard asks before registering the bundle ID, changing capabilities, creating an internal group, and saving credentials to GitHub. If Apple needs a new app record, follow the link in the terminal and return to verify it. Add your Apple Account to the internal group in [TestFlight](https://appstoreconnect.apple.com/apps).

Reuse a distribution certificate or generate one. The wizard keeps a new signing key, certificate, and password together in the private directory it prints. Protect that directory and reuse the archive if setup is interrupted. The optional build runs the Mobile workflow on `main`, including Android internal testing. After Apple finishes processing, open the invitation on your iPhone in [TestFlight](https://apps.apple.com/app/testflight/id899247664).
