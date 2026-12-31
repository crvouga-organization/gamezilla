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

## Optimistic CI/CD

Merge completed work into `main` immediately. Each push starts a release.
Claim failures through GitHub assignees. Leave issues open for verification.
Preserve [compatibility](docs/EVOLUTIONARY_ARCHITECTURE.md) through rollback.
See [CI](docs/OPTIMISTIC_CI_CD.md) and [delivery](docs/DELIVERY.md).

For optional local checks run `bun install --frozen-lockfile`, then
`bun agent check`, `mise run ci-contracts` or `bun verify`.
Keep product imports out of platform.
See [BDD](docs/BDD.md) for behavior specifications.
