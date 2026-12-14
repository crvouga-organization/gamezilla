# Product UI

Start with the closest production consumer. Use the public modules of
`@pkgs/ui-semantic-client-ts`. Keep routes, localized copy, availability
and recovery decisions in the feature. Keep styling and layout policy in
the design system.

- For a boolean preference use `PreferenceToggle` from `semantic-collection`.
  Its title names the switch. See `libs/game-menu-client-ts/src/game-settings-controls.tsx`
  for game preferences and choices.
- For a link use `<Entry behavior="visit" title={title} href={path} navigate={onNavigate} />`.
  Omit `navigate` for native links. See `libs/app-root-client-ts/src/diagnostics-section.tsx`.
- For a record use `behavior="read"`. For open, choose or perform, supply
  `run` or use `whenAvailable` for a capability that may disappear. Never
  replace an unavailable action with an empty function.
- Check `semantic-state` for loading, empty and failure, `semantic-action`
  for pending operations and `semantic-surface` for confirmation.
  Exercise cancellation, retry, keyboard access and repeated activation.

Before adding a public pattern, find repeated consumers and migrate them
together. Include invalid type cases and rendered interaction tests.
Run the affected package tests and `bun libs/tools-harness-ts/scripts/semantic-audit.ts`
with and without `--fixtures`. See [the benchmark](docs/semantic-ui-benchmark.md).
