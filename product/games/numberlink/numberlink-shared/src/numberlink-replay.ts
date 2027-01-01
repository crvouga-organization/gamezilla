import { present } from '@platform/assert-shared/present';
import { formatNotationCell } from './numberlink-notation-records';
import { readNumberlinkInput } from './numberlink-puzzle-packs';
import {
  connectedPairs,
  numberlinkComplete,
  validateNumberlinkState,
} from './numberlink-state';
import { slots } from './numberlink-terrain';
import type {
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkPath,
  NumberlinkState,
} from './numberlink-types';

function describe(path: NumberlinkPath, labels: ReadonlyMap<string, string>) {
  return {
    label: present(labels.get(path.pairId), 'saved pair'),
    from: formatNotationCell(present(path.cells[0], 'start')),
    to: formatNotationCell(present(path.cells.at(-1), 'end')),
  };
}

export function numberlinkReview(definition: string, state: string) {
  const input = readNumberlinkInput(definition, state);
  if (!input?.state.paths.length) return null;
  const { definition: board, state: saved } = input;
  if (
    saved.paths.length !== board.pairs.length ||
    !numberlinkComplete(board, saved)
  )
    return { kind: 'check' as const, ...input };
  let replay: ReturnType<typeof replayOf> | undefined;
  return {
    kind: 'solution' as const,
    get replay() {
      return (replay ??= replayOf(board, saved));
    },
  };
}

export function numberlinkReplay(definition: string, state: string) {
  const review = numberlinkReview(definition, state);
  return review?.kind === 'solution' ? review.replay : null;
}

export function numberlinkRedraw(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  from: string
) {
  const pair = definition.pairs.find(({ endpoints }) =>
    endpoints.some((cell) => formatNotationCell(cell) === from)
  );
  if (!pair || !connectedPairs(definition, state).includes(pair.id))
    return null;
  const path = state.paths.find(({ pairId }) => pairId === pair.id);
  const first = path?.cells[0];
  if (!path || !first) return null;
  const cells =
    formatNotationCell(first) === from ? path.cells : path.cells.toReversed();
  return practicePath(
    definition,
    state.paths,
    { pairId: pair.id, cells },
    new Map([[pair.id, pair.label]])
  );
}

function practicePath(
  definition: NumberlinkDefinition,
  paths: readonly NumberlinkPath[],
  selected: NumberlinkPath,
  labels: ReadonlyMap<string, string>
) {
  const fixed = paths.filter((path) => path.pairId !== selected.pairId);
  const available =
    slots(definition) -
    fixed.reduce((count, path) => count + path.cells.length, 0);
  const start: NumberlinkState = { paths: fixed };
  const origin = present(selected.cells[0], 'saved path start');
  return {
    entryCell: origin.y * definition.width + origin.x,
    pair: describe(selected, labels),
    start,
    attempt(action: NumberlinkAction) {
      if (action.pairId !== selected.pairId) return { kind: 'other' } as const;
      if (action.cells.length === 0)
        return { kind: 'cleared', state: start } as const;
      const result = validateNumberlinkState(definition, {
        paths: [...fixed, action],
      });
      if (!result.valid) return { kind: 'blocked' } as const;
      const state = result.value;
      if (numberlinkComplete(definition, state))
        return { kind: 'complete', state } as const;
      if (!connectedPairs(definition, state).includes(selected.pairId))
        return { kind: 'partial', state } as const;
      return {
        kind: 'gap',
        state,
        remaining: available - action.cells.length,
      } as const;
    },
  };
}

function replayOf(
  definition: NumberlinkDefinition,
  { paths }: NumberlinkState
) {
  const labels = new Map(definition.pairs.map((pair) => [pair.id, pair.label]));
  return {
    definition,
    length: paths.length,
    practice(step: number) {
      const current = paths[step - 1];
      return current ? practicePath(definition, paths, current, labels) : null;
    },
    frame(step: number, isolated = false) {
      const count = Math.max(0, Math.min(step, paths.length));
      const current = paths[count - 1];
      const visible = isolated && current ? [current] : paths.slice(0, count);
      return {
        state: { paths: visible },
        joined: visible.map((path) => path.pairId),
        pair: current && describe(current, labels),
      };
    },
  };
}
