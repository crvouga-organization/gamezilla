# Translate a player journey

Settings and Connection status are the first example. The device supplies the first supported language in preference order, then English. Choosing a language saves a private profile preference. Choosing **Device language** clears it so each device decides again. English ships inline. A translated screen requests one catalogue and offers a retry in Settings if it fails.

## Suggested order by repeat visits

This is an estimate. No player tracking was added.

1. Spaces, navigation, game chooser and invitations.
2. Boards, turn prompts, results and rematches, starting with chess against the computer.
3. Daily puzzles, the feed, lessons and analysis.
4. Friends, search, profiles and shared history.
5. Sign-in, billing, help and diagnostics.

## Convert one complete path

1. Start with an example in the owning specs. Include going back, an error and accessible names. Wrap each screen in [LanguageScope](../product/app-shell/app-root-client/src/language.tsx). For pages kept mounted, pass the active route condition as Settings does. Leave other routes in English.
2. Use the Solid Lingui macro’s `Trans` or reactive `useLingui().t` for whole sentences. Keep English plain. Use `plural` inside the tagged sentence, `#` for counts, the runtime’s `number` for other quantities and `dateTimeFormat` with the active locale for dates. Put names in named slots with `isolateName`. Keep names and game notation intact.
3. Extend [the flow file list](../product/app-shell/app-root-shared/tests/catalogue-coverage.ts), then run the commands below. Match IDs to complete sentences in each `language-catalogue-*.ts`. Preserve slots. Never edit generated English. Polish and Arabic are machine drafts awaiting native review. Require a fluent game player to review rules and refusals. Word Tiles dictionaries are separate.
4. Apply [the raw text test](../product/app-shell/app-root-client/tests/catalogue-copy.test.ts) to the next package. Remove exceptions as legacy labels move. The report counts extracted IDs, including shared ones. It cannot prove every state was seen.
5. Test phone and wide layouts. Use logical spacing and mirror navigation, switch travel and selection indicators. Check reading order, focus and overlays outside the frame. Keep board coordinates stable. Add new RTL locales to the frame direction mapping.

```sh
bun run task:i18n:compile
bun product/app-shell/app-root-shared/tests/catalogue-coverage.ts --messages
bun product/app-shell/app-root-shared/tests/catalogue-coverage.ts
```

## Evidence on 2026-12-30

[Examples](../product/app-shell/specs/language.feature) exercise a guest and a simulated account on two devices. Returning from Connection originally lost Polish. A mounted test and a local Chromium walkthrough now cover the return. Native review, production sync and owner acceptance remain unverified.
