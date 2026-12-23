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

test('compact command bar buttons shrink with a short game column container', () => {
  expect(commandBar).toMatch(
    /@container game-column \(width < 550px\) and \(height < 440px\)\s*\{\s*min-height: var\(--ui-control-size-md\);/
  );
  expect(commandBar).toMatch(
    /@container game-column \(width < 380px\)[\s\S]*?:global\(\.btn:not\(\[data-has-icon="true"\]\)\)\s*>\s*span\s*>\s*div\s*>\s*p\s*\{\s*font-size: var\(--ui-font-size-xs\);/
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
