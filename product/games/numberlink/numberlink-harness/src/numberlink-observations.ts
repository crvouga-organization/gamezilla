import { present } from '@platform/assert-shared/present';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { encodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { checkNumberlinkGaps } from '@product/numberlink-shared/numberlink-path-check';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import {
  connectedPairs,
  encodeNumberlinkState,
  numberlinkComplete,
} from '@product/numberlink-shared/numberlink-state';
import { namedCells } from './numberlink-fixtures';
import type { NumberlinkHarness } from './numberlink-system';

export function numberlinkPath(
  s: NumberlinkHarness,
  label: string
): string | null {
  const id = s.definition.pairs.find((pair) => pair.label === label)?.id;
  const path = s.state.paths.find((entry) => entry.pairId === id);
  return path === undefined ? null : namedCells(path.cells);
}

export function numberlinkPairConnected(
  s: NumberlinkHarness,
  label: string
): boolean {
  const id = s.definition.pairs.find((pair) => pair.label === label)?.id;
  return id !== undefined && connectedPairs(s.definition, s.state).includes(id);
}

export function numberlinkStatus(s: NumberlinkHarness): {
  readonly complete: boolean;
  readonly uncovered: number;
  readonly pairsConnected: number;
  readonly pairsTotal: number;
} {
  return {
    complete: numberlinkComplete(s.definition, s.state),
    uncovered:
      s.definition.width * s.definition.height -
      s.state.paths.reduce((total, path) => total + path.cells.length, 0),
    pairsConnected: connectedPairs(s.definition, s.state).length,
    pairsTotal: s.definition.pairs.length,
  };
}

export const numberlinkRefusal = (s: NumberlinkHarness): string | null =>
  s.refusal;
export const numberlinkPathsUnchanged = (s: NumberlinkHarness): boolean =>
  JSON.stringify(s.state) === JSON.stringify(s.prior);
export const numberlinkDefinitionUnchanged = (s: NumberlinkHarness): boolean =>
  JSON.stringify(s.definition) === s.original;
export const numberlinkEmpty = (s: NumberlinkHarness): boolean =>
  s.state.paths.length === 0;

export const numberlinkGaps = (s: NumberlinkHarness) =>
  checkNumberlinkGaps(s.definition, s.state);

export function pathHint(s: NumberlinkHarness) {
  const action = numberlinkPuzzlePacks.hint?.(
    encodeNumberlinkDefinition(s.definition),
    encodeNumberlinkState(s.definition, s.state)
  );
  if (action == null) return null;
  const path = present(parseNumberlinkAction(action), 'readable hint');
  const pair = present(
    s.definition.pairs.find((each) => each.id === path.pairId),
    'pair on board'
  );
  return { label: pair.label, path: namedCells(path.cells) };
}
