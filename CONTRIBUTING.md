# Contributing

This product is **source available, not open source**. The repository is public
so the code can be read; it is not an invitation to contribute, and
[`LICENSE`](LICENSE) grants no right to use, modify or redistribute it.

## Outside contributions are not accepted

- Pull requests from people who have not been explicitly authorized in writing
  by the copyright holder will be closed without review.
- Do not send patches, code suggestions or designs by any other channel
  either. Unsolicited material cannot be used, and sending it creates no
  obligation for the project.
- Opening an issue to report a bug in the public app is welcome. Do not
  include code you want merged.

If you have been authorized to contribute, the terms of that authorization
(including ownership of what you contribute) are the ones agreed in writing
with the copyright holder.

## Security issues

Never report a vulnerability in a public issue or pull request. Follow
[`SECURITY.md`](SECURITY.md).

## Verification

Pull requests run no checks and local checks are optional. Every merge to `main` releases.
Scheduled checks open an issue when they fail, and agents fix it.

Entry points in `apps`. No `product` imports in `platform`. Check manifests and tests.
Run `bun install --frozen-lockfile` then `mise run` with `check -- @scope/package`,
`ci-contracts` for CI edits, `verify-pr` cached before review and `verify` for release.

See the [factory ledger](product/developer-tools/release-gate-harness/factory-hardening.json) and [BDD](docs/BDD.md).
