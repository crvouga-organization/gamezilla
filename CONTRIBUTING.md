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

Use `apps` for entry points, `product` for product code and `platform` for
product-agnostic code (`platform` never imports `product`). Check manifest
and tests.
Run `bun install --frozen-lockfile`,
`mise run check -- @scope/package`, `mise run ci-contracts` for CI edits,
`mise run verify-pr` with local caching before review and `mise run verify` for release.

PR, queue and UI workflows require separate digest approval. See the
[factory ledger](factory-hardening.json) and [behavior guide](docs/BDD.md).
