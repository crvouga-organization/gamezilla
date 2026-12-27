import { present } from '@platform/assert-shared/present';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { contentClient } from '@product/game-puzzle-harness/content-actions';
import {
  CONTENT,
  CONTENT_TARGET,
  type ContentHarness,
} from '@product/game-puzzle-harness/content-system';
import { replacePositionHistory } from '@product/game-puzzle-harness/refuse-position-save';
import {
  NUMBERLINK_CATALOG,
  NUMBERLINK_CATALOG_TARGET,
} from '@product/numberlink-harness/numberlink-catalog';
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

function losesRetriedMove(
  definition: SystemDefinition<ContentHarness>,
  correct: SystemTarget<ContentHarness>,
  where: 'device' | 'server'
): KnownDefect {
  const faulty = systemTarget<ContentHarness>({
    ...definition,
    id: definition.id + '@defect',
    settle: async (probe) => {
      await definition.settle?.(probe);
      const s = probe.surface;
      if (s.retriedPosition === null) return;
      const { offline } = s.retriedPosition;
      const history = present(offline.history, 'offline history');
      await replacePositionHistory(
        where === 'server' ? s.server.db : contentClient(s, 'bob:tablet').db,
        present(offline.id, 'offline position'),
        {
          ...history,
          entries: history.entries.map((entry, index) =>
            index === history.cursor
              ? { ...entry, state: s.game.positionExample.initial }
              : entry
          ),
        }
      );
    },
  });
  return {
    name: `the ${where} keeps the retried ${definition.id} move with the previous board`,
    breaks: 'puzzle.retried-position-survives-recovery',
    correct,
    faulty,
  };
}

export const WORKSPACE_DEFECTS: readonly KnownDefect[] = [
  losesRetriedMove(CONTENT, CONTENT_TARGET, 'server'),
  losesRetriedMove(SOKOBAN, SOKOBAN_TARGET, 'device'),
  losesRetriedMove(NUMBERLINK_CATALOG, NUMBERLINK_CATALOG_TARGET, 'server'),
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
