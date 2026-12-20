import { present } from '@pkgs/assert-root-shared-ts/present';
import { formatNotationCell } from './numberlink-notation-records';
import { readNumberlinkInput } from './numberlink-puzzle-content';
import { numberlinkComplete } from './numberlink-state';
import type {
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

function replayOf(
  definition: NumberlinkDefinition,
  { paths }: NumberlinkState
) {
  const labels = new Map(definition.pairs.map((pair) => [pair.id, pair.label]));
  return {
    definition,
    length: paths.length,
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
