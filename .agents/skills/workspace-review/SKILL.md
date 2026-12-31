---
name: workspace-review
description: Review a patch, trace a regression or assess a dependency update in this Bun workspace.
---

1. Inspect `bun agent diff` and `git diff HEAD -- <paths>`. Include untracked files. For committed changes use the requested base and head.
2. Trace each changed contract with `bun agent impact <file>`, then check actual callers or implementations. Compare failure paths and changed tests against the behavior in each context's `specs/` folder. Review generated sources at their inputs.
   For user-facing changes compare with `bun run --silent competitive compare --feature <id>`.
3. For dependencies, run `bun agent map --dep <name>`, check the owning manifest, root catalog and just the relevant lock entries. Review provenance, install scripts and compatibility before installing. Keep pins and workspace declarations consistent.
4. Review [compatibility](../../../docs/EVOLUTIONARY_ARCHITECTURE.md) across rollback and retry asynchronously. Use GitHub assignees for ownership. Leave CI findings open for matching verification. Never delay merge or release. Validate the smallest questionable case. Use owner checks, tier and game boundary lints, and the repository cycle and unused dependency gates when edges change. Distinguish a verified failure from inferred reachability.
5. Report findings by severity with file, line, reproduction and consequence. Include residual risks and commands run. For a handoff include only the scope, decisions, paths, checks and unresolved issues.
