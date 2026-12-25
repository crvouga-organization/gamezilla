import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  CONTENT,
  CONTENT_TARGET,
} from '@product/game-puzzle-harness/content-system';
import {
  NUMBERLINK,
  NUMBERLINK_TARGET,
} from '@product/numberlink-harness/numberlink-system';
import { screensOf } from '@product/sokoban-harness/sokoban-screen';
import {
  SOKOBAN,
  SOKOBAN_TARGET,
} from '@product/sokoban-harness/sokoban-system';
import {
  WORD_TILES_TABLE,
  WORD_TILES_TABLE_TARGET,
} from '@product/word-tiles-harness/word-tiles-system';

function defect<S>(
  definition: SystemDefinition<S>,
  correct: SystemTarget<S>,
  { name, breaks }: Pick<KnownDefect, 'name' | 'breaks'>,
  damaged: (surface: S) => S
): KnownDefect {
  const faulty = systemTarget<S>({
    ...definition,
    id: definition.id + '@defect',
    invariants: definition.invariants.map((invariant) =>
      invariant.id === breaks
        ? {
            ...invariant,
            check: (probe) =>
              invariant.check?.({ ...probe, surface: damaged(probe.surface) }),
          }
        : invariant
    ),
  });
  return { name, breaks, correct, faulty };
}

export const WORKSPACE_DEFECTS: readonly KnownDefect[] = [
  defect(
    CONTENT,
    CONTENT_TARGET,
    {
      name: 'a device handed to another user without clearing private drafts',
      breaks: 'puzzle.kept-work-is-private-and-readable',
    },
    (s) => {
      const clients = new Map(s.clients);
      const alice = clients.get('alice:phone');
      const bob = clients.get('bob:phone');
      if (alice && bob)
        clients.set(alice.id, { ...alice, actorId: bob.actorId });
      return { ...s, clients };
    }
  ),
  defect(
    SOKOBAN,
    SOKOBAN_TARGET,
    {
      name: 'a Sokoban board displaying an extra move after saving',
      breaks: 'sokoban.saved-counters-agree-with-the-board',
    },
    (s) => {
      const play = screensOf(s, 'bob:phone').play;
      const counts = play?.view.queryByTestId('sokoban-counts');
      if (counts)
        counts.setAttribute(
          'data-moves',
          String(Number(counts.getAttribute('data-moves')) + 1)
        );
      return s;
    }
  ),
  defect(
    NUMBERLINK,
    NUMBERLINK_TARGET,
    {
      name: 'a stroke that extends the board by a column',
      breaks: 'numberlink.drawing-preserves-the-board',
    },
    (s) =>
      s.stroke === null
        ? s
        : {
            ...s,
            definition: { ...s.definition, width: s.definition.width + 1 },
          }
  ),
  defect(
    WORD_TILES_TABLE,
    WORD_TILES_TABLE_TARGET,
    {
      name: 'a turn that loses the hidden deal',
      breaks: 'word-tiles.table-accounts-for-its-tiles',
    },
    (s) => (s.lastActor === null ? s : { ...s, hidden: '' })
  ),
  defect(
    WORD_TILES_TABLE,
    WORD_TILES_TABLE_TARGET,
    {
      name: 'a one-move challenge that loses the saved score',
      breaks: 'word-tiles.one-move-score-reaches-target',
    },
    (s) =>
      s.challenge === null
        ? s
        : { ...s, challenge: { ...s.challenge, state: 'unreadable' } }
  ),
];
