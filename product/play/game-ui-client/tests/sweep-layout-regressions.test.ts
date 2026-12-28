import { expect, test } from 'bun:test';
import { join } from 'node:path';

const layoutDir = join(import.meta.dir, '..', 'src', 'game-session-layout');
const commandBar = await Bun.file(
  join(layoutDir, 'command-bar.module.css')
).text();
const fixedStage = await Bun.file(
  join(layoutDir, 'fixed-stage.module.css')
).text();
const sessionLayout = await Bun.file(
  join(layoutDir, 'game-session-layout.module.css')
).text();

test('command bar delegates button internals to the design system', () => {
  expect(commandBar).not.toMatch(
    /> span|data-button-(face|icon|label)|\bsvg\b/
  );
});

test('compact board commands fit two lines below the icon in the 56px strip', () => {
  const row = commandBar
    .split('.commandBar[data-layout="bar"]\n    [data-command-part="row"] {')[1]
    ?.split('&:has([data-playback-speed])')[0];
  expect(row).toContain('--action-label: var(--ui-text-caption-size)');
  expect(row).toContain('--action-icon: var(--ui-space-5)');
  expect(row).toContain('--action-gap: var(--ui-space-0)');
});

test('More can lift commands above the fixed controls in both orientations', async () => {
  const rail = await Bun.file(join(layoutDir, 'side-rail.module.css')).text();
  expect(commandBar).toMatch(
    /\[data-game-slot="controls"\]:has\([^)]*\[data-command-part="row"\]\[data-expanded="true"\]\s*\)\s*\{[^}]*overflow: visible;/
  );
  expect(rail).toMatch(
    /\[data-command-part="row"\]:not\(\[data-expanded="true"\]\)\s*\{[^}]*overflow: auto hidden;/
  );
});

test('companion column centers safely and lets timed replay clocks take their height', () => {
  expect(fixedStage).toMatch(
    /\.companion\s*\{[\s\S]*?justify-content: safe center;/
  );
  expect(sessionLayout).toMatch(
    /\[data-game-replay\]:has\(\[data-game-players\]\)\s*>\s*\[data-game-slot="companion"\]:has\(> p\)\s*\{\s*block-size: auto;\s*\}/
  );
});

test('narrow game tools compact padding and short screen intros with actions keep height', () => {
  expect(sessionLayout).toMatch(
    /@container game-column \(width < 360px\)[\s\S]*?\[data-component="GameActionBar"\][\s\S]*?padding-inline: var\(--ui-space-2\);/
  );
  expect(sessionLayout).toMatch(
    /@container game-column \(width < 880px\) and \(height < 440px\)[\s\S]*?\[data-screen-intro\]\[data-has-actions="true"\]:first-child:not\(\s*\.compactFixed\s*\)\s*\{\s*flex-basis: auto;/
  );
});
