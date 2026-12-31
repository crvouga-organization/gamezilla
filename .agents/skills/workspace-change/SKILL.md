---
name: workspace-change
description: Implement features, fix regressions or refactor TypeScript across this repository’s workspace boundaries.
---

1. State one outcome. Follow [Evolutionary Architecture](../../../docs/EVOLUTIONARY_ARCHITECTURE.md). Find the owning manifest with `bun agent map <topic>` and compare a sibling implementation. Check matching features in the context's `specs/` folder for behavior changes. For user-facing work run `bun run --silent competitive compare --feature <id>` first and meet its goal.
2. For a bug, reproduce with the smallest Bun test. Record the failing assertion. For a feature, add a consumer example and one boundary case. Save seeds. Test upgrade, rollback and retry.
3. Inspect `bun agent context <symbol> --tests`. Before a rename or type change use `refs` and `impact <file>`. Check re-exports, type-only users and dynamic registrations separately. Use Serena rename when available.
4. Edit the owner and verified consumers. Respect tier and game rules (`platform` never imports `product`; a game imports no other game or `game-catalog`). Keep `-shared` code independent of host runtime APIs. Follow existing I/O declarations and test fixtures.
5. Claim CI work by GitHub assignment. Merge immediately. Let verification close issues. Optional local feedback includes the focused test and `bun agent check`. For a shared contract validate consumers with `check --path <workspace>`. Compare the final patch to the original assertion. Report skipped coverage explicitly.
