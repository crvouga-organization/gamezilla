import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SOLO_SPACES_TARGETS, soloPages, soloTarget } from '../src/targets';

const LIST = 'solo-space-list.ts';
const [correct] = SOLO_SPACES_TARGETS;

async function defect(
  name: string,
  breaks: string,
  find: string,
  replace: string
): Promise<KnownDefect> {
  const pages = await soloPages([{ file: LIST, find, replace }]);
  return {
    name,
    breaks: `solo-spaces.${breaks}`,
    faulty: soloTarget({ id: `solo-spaces/two-homes@${name}`, pages }),
    correct: present(correct, 'the target'),
  };
}

export const SOLO_DEFECTS: readonly KnownDefect[] = await Promise.all([
  defect(
    'forgets-a-refused-space',
    'a-started-space-stays',
    'marked({ sharing: undefined })',
    'forgotten'
  ),
  defect(
    'shares-without-a-turn',
    'a-stopped-space-does-not-run',
    'deviceTurn(`solo-space:${spaceId}`, async () => {',
    '(async (work: () => Promise<T>) => work())(async () => {'
  ),
  defect(
    'forgets-the-name-on-the-way',
    'the-last-name-counts',
    'await upload(entry.title);',
    'await upload(null);'
  ),
  defect(
    'does-not-mark-a-share',
    'a-space-lives-in-one-place',
    'marked({ sharing: true })',
    'marked({})'
  ),
  defect(
    'breaks-when-another-tab-writes',
    'no-failure-is-left-alone',
    'void read().catch(() => undefined);',
    "throw new Error('nobody handles this');"
  ),
  defect(
    'never-finishes-a-share',
    'every-wish-is-answered',
    'await upload(entry.title);',
    'await upload(entry.title); await new Promise(() => undefined);'
  ),
  defect(
    'does-not-hear-other-tabs',
    'every-tab-shows-the-same-spaces',
    'kv?.onChangeElsewhere?.(',
    '(undefined as typeof kv)?.onChangeElsewhere?.('
  ),
  defect(
    'leaves-an-interrupted-share',
    'an-interrupted-share-is-finished',
    'if (entry === undefined || entry.stopped === true) return;',
    'if (entry === undefined || entry.stopped === true || entry.sharing) return;'
  ),
  defect(
    'cannot-change-a-shared-space',
    'every-tab-works-again',
    'await change.finishSharing();',
    "throw new Error('the space is not here');"
  ),
]);
