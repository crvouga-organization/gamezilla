import { present } from '@pkgs/assert-root-shared-ts/present';
import { decodeNumberlinkDefinition } from './numberlink-definition';
import { formatNotationCell } from './numberlink-notation-records';
import { decodeNumberlinkState, numberlinkComplete } from './numberlink-state';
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
  const board = decodeNumberlinkDefinition(definition);
  if (!board.valid) return null;
  const saved = decodeNumberlinkState(board.value, state);
  if (!saved.valid || !saved.value.paths.length) return null;
  return numberlinkComplete(board.value, saved.value)
    ? { kind: 'solution' as const, replay: replayOf(board.value, saved.value) }
    : { kind: 'check' as const, definition: board.value, state: saved.value };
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
