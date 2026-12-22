---
name: workspace-change
description: Implement features, fix regressions or refactor TypeScript across this repository’s workspace boundaries.
---

1. State one observable outcome. Find the owning manifest with `bun agent map <topic>` and compare a sibling implementation. Check matching features under specs for behavior changes. For user-facing work run `bun run --silent competitive compare --feature <id>` first and meet its goal.
2. For a bug, reproduce with the smallest Bun test. Record the failing assertion. For a feature, add a consumer example and one boundary case. Preserve deterministic seeds for property failures.
3. Inspect `bun agent context <symbol> --tests`. Before a rename or type change use `refs` and `impact <file>`. Check re-exports, type-only users and dynamic registrations separately. Use Serena rename when available.
4. Edit the owner and verified consumers. Keep shared code independent of platform APIs. Follow existing I/O declarations and test fixtures.
5. Run the focused test, then `bun agent check`. For a shared contract validate consumers with `check --path <workspace>`. Compare the final patch to the original assertion. Report skipped coverage explicitly.
