import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { selectedPlay } from './attempt-actions';
import { closeBuilders } from './builder-session';
import { openLibraryEntry } from './content-screen-places';
import { contentWait, waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';
import { mountContentExample } from './mount-content-example';

const RULES_CHANGED = 'PUZZLE_RULES_CHANGED';

export const changeGameRules = defineAction({
  pool: false,
  name: 'changeGameRules',
  act: (s: ContentHarness) => {
    s.rules.version += 1;
    closeBuilders(s);
  },
});

export async function resumeAttemptOnScreen(
  s: ContentHarness,
  clientId: string
): Promise<void> {
  const selection = selectedPlay(s, clientId);
  s.notices.delete(clientId);
  s.lastResult.delete(clientId);
  const view = await mountContentExample(s, clientId);
  try {
    await openLibraryEntry(
      contentWait(s),
      view,
      `content-attempt-${selection.attemptId}`
    );
    await waitForContent(s, () =>
      Promise.resolve(view.queryByTestId('content-attempt') !== null)
    );
    if (view.queryByTestId('content-attempt-rules-changed') !== null)
      s.notices.set(clientId, RULES_CHANGED);
  } finally {
    view.unmount();
  }
}

export const resumeAttemptThroughScreen = defineAction({
  pool: false,
  name: 'resumeAttemptThroughScreen',
  act: resumeAttemptOnScreen,
});

export async function toldRulesChanged(
  s: ContentHarness,
  clientId: string
): Promise<boolean> {
  const result = s.lastResult.get(clientId);
  if (result?.ok === false) return result.failures[0]?.code === RULES_CHANGED;
  if (s.notices.get(clientId) === RULES_CHANGED) return true;
  if (!s.playSelections.has(clientId)) return false;
  await resumeAttemptOnScreen(s, clientId);
  return s.notices.get(clientId) === RULES_CHANGED;
}

export const EDITION_RULES_ACTIONS = [
  changeGameRules,
  resumeAttemptThroughScreen,
] as const;
