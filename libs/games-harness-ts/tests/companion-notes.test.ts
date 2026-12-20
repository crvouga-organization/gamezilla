import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { readCopiedText } from '@libs/game-session-harness-ts/puzzle-link';
import { actorPage } from '@libs/harness-ts/actor-page';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof actorUi>>;

const first = 'Check the center before committing.';
const second = 'Private reply idea: look for a different route.';
const discarded = 'Discard this edit';

async function saveLine(s: OpenHarness, id: string) {
  const { fixtures } = turnConformanceGameOf({ id }, 'private move notes');
  await s.apply(establishGameSession, id, {
    history: fixtures.firstSideVictory,
  });
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-review-first').tap();
  await ui.get('companion-analysis-open').tap();
  const recorded = ui.get('companion-analysis-recorded');
  await recorded.tap();
  await recorded.tap();
  const line = fixtures.firstSideVictoryLabels.slice(0, 2).join(' · ');
  await ui.get('companion-analysis-path').expect.text(line);
  await ui.get('companion-note-edit').expect.hidden();
  await ui.get('companion-line-save').tap();
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await ui.get('companion-line-share').tap();
  const code = present(await ui.get('companion-line-code').text(), 'line code');
  await ui.get('companion-line-share').tap();
  return { ui, line, code };
}

async function edit(ui: Ui, text: string, action: 'save' | 'cancel') {
  await ui.get('companion-note-edit').tap();
  const input = ui.get('companion-note-input');
  await input.expect.visible();
  expect(await input.attribute('maxlength')).toBe('240');
  await input.clear();
  if (text) await input.input(text);
  await ui.get('companion-note-' + action).tap();
  await input.expect.hidden();
  if (action === 'save') await ui.get('companion-note-done').tap();
}

async function checkNote(ui: Ui, ply: 1 | 2) {
  const note = ui.get('companion-note-text');
  const text = ply === 1 ? first : second;
  const step = ui.get('companion-analysis-step-' + ply);
  expect(await step.attribute('aria-current')).toBe('step');
  const label = present(await step.text(), 'selected move');
  await note.expect.text(`Move ${ply} · ${label} · ${text}`);
}

async function writeNotes(ui: Ui) {
  const note = ui.get('companion-note-text');
  await edit(ui, second, 'save');
  await checkNote(ui, 2);
  await ui.get('companion-analysis-step-1').tap();
  await note.expect.hidden();
  await edit(ui, first, 'save');
  await checkNote(ui, 1);
  await edit(ui, discarded, 'cancel');
  await checkNote(ui, 1);
  await ui.get('companion-note-next').tap();
  await checkNote(ui, 2);
  await ui.get('companion-note-next').tap();
  await checkNote(ui, 1);
  await ui.get('companion-analysis-next').tap();
  await checkNote(ui, 2);
}

async function reopen(ui: Ui, line: string, absent: string) {
  await ui.get('companion-analysis-close').tap();
  await ui.get('game-history-review-forward').tap();
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-note-text').expect.hidden();
  await ui.get('companion-line-saved').tap();
  const restore = ui.get('companion-line-restore');
  await restore.expect.text(line);
  const search = ui.get('companion-line-search');
  await search.input(absent);
  await ui.get('companion-line-search-empty').expect.visible();
  await restore.expect.hidden();
  await ui.get('companion-line-search-clear').tap();
  await restore.expect.text(line);
  await search.input('private reply');
  await restore.expect.text(line);
  await restore.tap();
  await ui.get('companion-analysis-path').expect.text(line);
}

async function checkPrivacy(s: OpenHarness, ui: Ui, code: string) {
  await ui.get('companion-line-share').tap();
  await ui.get('companion-line-code').expect.text(code);
  await ui.get('companion-line-copy').tap();
  await ui.get('companion-line-copy').expect.text('Line copied');
  expect(await s.read(readCopiedText, 'alice')).toBe(code);
  await ui.get('companion-rehearse-start').tap();
  await ui.get('companion-rehearse-prompt').expect.visible();
  await ui.get('companion-note-text').expect.hidden();
  await ui.get('companion-note-edit').expect.hidden();
  const page = await s.read(actorPage, 'alice');
  expect(page.textContent).not.toContain(first);
  expect(page.textContent).not.toContain(second);
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-exit').tap();
  await checkNote(ui, 2);
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' keeps notes on their saved moves and out of line sharing and rehearsal', async () => {
    await using s = await openConformanceHarness({ mode: 'fast' });
    const { ui, line, code } = await saveLine(s, id);
    const note = ui.get('companion-note-text');
    await writeNotes(ui);
    await reopen(ui, line, discarded);
    await checkNote(ui, 2);
    await checkPrivacy(s, ui, code);
    await ui.get('companion-analysis-undo').tap();
    await checkNote(ui, 1);
    await edit(ui, '', 'save');
    await note.expect.hidden();
    await reopen(ui, line, first);
    await checkNote(ui, 2);
    await ui.get('companion-analysis-step-1').tap();
    await note.expect.hidden();
    await ui.get('companion-line-progress').expect.visible();
    await ui.get('companion-analysis-close').tap();
  }, 120_000);
}
