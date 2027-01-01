import { t } from '@lingui/core/macro';
import type { PuzzlePacksFrame } from '@product/game-puzzle-client/puzzle-packs-client';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { formatNotationCell } from '@product/numberlink-shared/numberlink-notation-records';
import {
  numberlinkPuzzlePacks,
  readNumberlinkInput,
} from '@product/numberlink-shared/numberlink-puzzle-packs';
import { connectedPairs } from '@product/numberlink-shared/numberlink-state';
import {
  type EndpointPair,
  type NumberlinkDefinition,
  type NumberlinkPath,
  type NumberlinkState,
  sameCell,
} from '@product/numberlink-shared/numberlink-types';

function extendsLine(previous: NumberlinkPath, path: NumberlinkPath) {
  const cells = path.cells;
  const first = cells[0];
  const last = cells.at(-1);
  const start = previous.cells[0];
  if (!first || !last || !start || previous.cells.length >= cells.length)
    return;
  const forward = sameCell(first, start);
  const fits = previous.cells.every((cell, index) => {
    const step = cells[forward ? index : cells.length - 1 - index];
    return step && sameCell(step, cell);
  });
  return fits ? formatNotationCell(forward ? last : first) : undefined;
}

function cutLineLabel(
  board: NumberlinkDefinition,
  before: NumberlinkState,
  after: NumberlinkState,
  id: string
) {
  const lengths = new Map(
    after.paths.map((line) => [line.pairId, line.cells.length])
  );
  const cut = before.paths.find(
    (line) =>
      line.pairId !== id && (lengths.get(line.pairId) ?? 0) < line.cells.length
  );
  return board.pairs.find((item) => item.id === cut?.pairId)?.label;
}

function explainSpecialCell(
  board: NumberlinkDefinition,
  path: NumberlinkPath,
  label: string
) {
  const lock = board.locks?.find(
    (item) =>
      item.pairId === path.pairId &&
      path.cells.some((cell) => sameCell(cell, item.cell))
  );
  if (lock) {
    const square = formatNotationCell(lock.cell);
    return t`${square} is reserved for pair ${label}. The line goes through it.`;
  }
  const bridge = board.bridges?.find((item) =>
    path.cells.some((cell) => sameCell(cell, item))
  );
  if (bridge) {
    const square = formatNotationCell(bridge);
    return t`Pair ${label} goes straight through the bridge at ${square}. Lines can cross there without joining.`;
  }
  return null;
}

function describePath(
  pair: EndpointPair,
  path: NumberlinkPath,
  saved: NonNullable<ReturnType<typeof readNumberlinkInput>>,
  after: NumberlinkState
) {
  const { definition: board, state: before } = saved;
  const label = pair.label;
  const other = cutLineLabel(board, before, after, pair.id);
  if (other)
    return t`Pair ${label} cut the line for pair ${other}. Draw around it.`;
  const from = formatNotationCell(pair.endpoints[0]);
  const to = formatNotationCell(pair.endpoints[1]);
  const previous = before.paths.find((line) => line.pairId === pair.id);
  if (previous) {
    const end = extendsLine(previous, path);
    return end
      ? t`Your line for pair ${label} continued to ${end}.`
      : t`Pair ${label} now takes a different route from ${from} to ${to}.`;
  }
  return (
    explainSpecialCell(board, path, label) ??
    t`Pair ${label} connects ${from} to ${to}.`
  );
}

const explainPath: NonNullable<PuzzlePacksFrame['explainHint']> = ({
  definition,
  before,
  action,
  after,
}) => {
  const step = numberlinkPuzzlePacks.rules.apply(definition, before, action);
  if (!step.accepted || step.state !== after) return null;
  const path = parseNumberlinkAction(action);
  const saved = readNumberlinkInput(definition, before);
  const next = readNumberlinkInput(definition, after);
  if (!path || !saved || !next) return null;
  const board = saved.definition;
  const pair = board.pairs.find((item) => item.id === path.pairId);
  if (!pair || !connectedPairs(board, next.state).includes(pair.id))
    return null;
  return describePath(pair, path, saved, next.state);
};

export const numberlinkContentFrame: PuzzlePacksFrame = {
  explainHint: explainPath,
  stats: {
    connectedPairs: () => t`Pairs`,
    coveredCells: () => t`Cells`,
    fillPercent: () => t`Fill (%)`,
  },
  statTotals: {
    connectedPairs: 'totalPairs',
    coveredCells: 'totalCells',
  },
  figuresPlacement: 'board',
  turnStatus: () => null,
};
