import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { GATE_DIRECTIONS } from '@product/numberlink-shared/numberlink-special-tiles';
import {
  reserved,
  terrainIssues,
  touching,
} from '@product/numberlink-shared/numberlink-terrain';
import {
  type Cell,
  type EndpointPair,
  type GateDirection,
  type NumberlinkDefinition,
  sameCell,
  type WrapMode,
} from '@product/numberlink-shared/numberlink-types';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';

type Tool =
  | 'new'
  | 'pair'
  | 'hole'
  | 'wall'
  | 'bridge'
  | 'portal'
  | 'lock'
  | 'gate'
  | 'erase';
type Change = (next: NumberlinkDefinition | null, refusal: string) => boolean;
function erase(board: NumberlinkDefinition, cell: Cell): NumberlinkDefinition {
  const other = (c: Cell) => !sameCell(c, cell);
  return {
    ...board,
    holes: board.holes?.filter(other),
    bridges: board.bridges?.filter(other),
    walls: board.walls?.filter((link) => link.every(other)),
    portals: board.portals?.filter((link) => link.every(other)),
    locks: board.locks?.filter((lock) => other(lock.cell)),
    gates: board.gates?.filter((gate) => other(gate.cell)),
  };
}

function toggleLock(
  board: NumberlinkDefinition,
  cell: Cell,
  pair: EndpointPair | undefined
): NumberlinkDefinition | null {
  const existing = board.locks?.find((lock) => sameCell(lock.cell, cell));
  if (existing) {
    return {
      ...board,
      locks: board.locks?.filter((lock) => !sameCell(lock.cell, cell)),
    };
  }
  if (!pair) return null;
  return {
    ...board,
    locks: [...(board.locks ?? []), { cell, pairId: pair.id }],
  };
}

function nextGateDirection(
  board: NumberlinkDefinition,
  current: GateDirection | undefined
): GateDirection {
  const allowed: readonly GateDirection[] = board.hex
    ? ['e', 'w']
    : GATE_DIRECTIONS;
  assert.positiveInteger(
    allowed.length,
    'allowed gate directions must be non-empty'
  );
  const idx = current ? allowed.indexOf(current) : -1;
  return allowed[(idx + 1) % allowed.length] ?? 'e';
}

function placeOrRotateGate(
  board: NumberlinkDefinition,
  cell: Cell
): NumberlinkDefinition | null {
  const gates = board.gates ?? [];
  const existing = gates.find((gate) => sameCell(gate.cell, cell));
  const candidates: readonly GateDirection[] = board.hex
    ? ['e', 'w']
    : GATE_DIRECTIONS;
  let dir = nextGateDirection(board, existing?.direction);
  for (const _direction of candidates) {
    const rest = gates.filter((gate) => !sameCell(gate.cell, cell));
    const next: NumberlinkDefinition = {
      ...board,
      gates: [...rest, { cell, direction: dir }],
    };
    if (terrainIssues(next).length === 0) return next;
    dir = nextGateDirection(board, dir);
  }
  return null;
}

function feature(args: {
  board: NumberlinkDefinition;
  tool: Tool;
  cell: Cell;
  start: Cell | undefined;
  selectedPair: EndpointPair | undefined;
}): NumberlinkDefinition | null {
  const { board, tool, cell, start, selectedPair } = args;
  if (tool === 'erase') return erase(board, cell);
  if (tool === 'hole')
    return { ...board, holes: [...(board.holes ?? []), cell] };
  if (tool === 'bridge')
    return { ...board, bridges: [...(board.bridges ?? []), cell] };
  if (tool === 'lock') return toggleLock(board, cell, selectedPair);
  if (tool === 'gate') return placeOrRotateGate(board, cell);
  if (!start) return null;
  return linkFeature(board, tool, start, cell);
}
function linkFeature(
  board: NumberlinkDefinition,
  tool: Tool,
  start: Cell,
  cell: Cell
): NumberlinkDefinition | null {
  if (tool === 'portal')
    return { ...board, portals: [...(board.portals ?? []), [start, cell]] };
  return toggleWall(board, start, cell);
}

function toggleWall(
  board: NumberlinkDefinition,
  start: Cell,
  cell: Cell
): NumberlinkDefinition | null {
  if (!touching(board, start, cell)) return null;
  const walls = board.walls ?? [];
  const remaining = walls.filter(
    (link) =>
      !link.some((c) => sameCell(c, start)) ||
      !link.some((c) => sameCell(c, cell))
  );
  return {
    ...board,
    walls:
      remaining.length === walls.length ? [...walls, [start, cell]] : remaining,
  };
}

type WrapOption = 'none' | WrapMode;

function wrapControl(
  board: () => NumberlinkDefinition | null,
  change: Change,
  reset: () => void
) {
  const { t } = useLingui();
  return (value: WrapOption) => {
    const current = board();
    if (!current) return;
    const { wrap: _removed, ...rest } = current;
    const next: NumberlinkDefinition =
      value === 'none' ? rest : { ...rest, wrap: value };
    reset();
    const issues = terrainIssues(next);
    change(
      issues.length ? null : next,
      issues[0]?.message ??
        t`Adjust board size before enabling wrap-around edges.`
    );
  };
}

function shapeControl(
  board: () => NumberlinkDefinition | null,
  change: Change,
  reset: () => void
) {
  const { t } = useLingui();
  const shape = (value: string) => {
    const current = board();
    if (!current) return;
    const next = { ...current, hex: value === 'hex' };
    reset();
    change(
      terrainIssues(next).length ? null : next,
      t`Remove diagonal walls before switching grids.`
    );
  };
  return shape;
}

function checked(next: NumberlinkDefinition | null) {
  return next && terrainIssues(next).length === 0 ? next : null;
}

function taken(board: NumberlinkDefinition, cell: Cell) {
  return (
    reserved(board, cell) ||
    board.pairs.some((pair) => pair.endpoints.some((c) => sameCell(c, cell)))
  );
}

function invalidPair(tool: Tool, board: NumberlinkDefinition, cell: Cell) {
  return ['new', 'portal'].includes(tool) && taken(board, cell);
}
function missingPair(tool: Tool, board: NumberlinkDefinition) {
  return (tool === 'lock' || tool === 'pair') && board.pairs.length === 0;
}

function needsAnchor(tool: Tool, first: number | undefined) {
  return first === undefined && ['new', 'wall', 'portal'].includes(tool);
}
function createToolSelection(board: () => NumberlinkDefinition | null) {
  const [tool, setTool] = createSignal<Tool>(
    untrack(board)?.pairs.length === 0 ? 'new' : 'pair'
  );
  const [anchor, setAnchor] = createSignal<{
    board: NumberlinkDefinition;
    index: number;
  } | null>(null);
  const pending = () => {
    const first = anchor();
    return first?.board === board() ? first.index : undefined;
  };
  const select = (value: Tool) => {
    setAnchor(null);
    setTool(value);
  };
  return { tool, pending, select, setAnchor };
}
type TerrainToolDeps = {
  readonly board: () => NumberlinkDefinition | null;
  readonly selectedPair: () => EndpointPair | undefined;
  readonly change: Change;
  readonly placePair: (index: number) => void;
  readonly add: (first: Cell, second: Cell) => void;
};

export function createTerrainTools(deps: TerrainToolDeps) {
  const { board, selectedPair, change, placePair, add } = deps;
  const { t } = useLingui();
  const { tool, pending, select, setAnchor } = createToolSelection(board);
  const shape = shapeControl(board, change, () => setAnchor(null));
  const wrap = wrapControl(board, change, () => setAnchor(null));
  const refusal = () =>
    tool() === 'wall'
      ? t`Choose two neighboring playable cells.`
      : tool() === 'gate'
        ? t`Choose a tile between two open neighboring cells.`
        : t`Choose an empty cell away from endpoints and other features.`;
  const place = (index: number) => {
    const current = board();
    if (!current) return;
    if (missingPair(tool(), current)) return;
    if (tool() === 'pair') {
      placePair(index);
      return;
    }
    const cell = (i: number) => {
      assert.positiveInteger(
        current.width,
        'numberlink board width must be a positive integer'
      );
      return {
        x: i % current.width,
        y: Math.floor(i / current.width),
      };
    };
    const first = pending();
    if (invalidPair(tool(), current, cell(index))) {
      change(null, t`Choose a free tile.`);
      return;
    }
    if (needsAnchor(tool(), first)) {
      setAnchor({ board: current, index });
      return;
    }
    setAnchor(null);
    if (first === index) return;
    if (first !== undefined && tool() === 'new') {
      add(cell(first), cell(index));
      select('pair');
      return;
    }
    const next = feature({
      board: current,
      tool: tool(),
      cell: cell(index),
      start: first === undefined ? undefined : cell(first),
      selectedPair: selectedPair(),
    });
    change(checked(next), refusal());
  };
  return { tool, pending, select, shape, wrap, place };
}

function toolHint(props: {
  controls: ReturnType<typeof createTerrainTools>;
  board: NumberlinkDefinition;
  selectedLabel?: string | undefined;
}) {
  const { t } = useLingui();
  const pairedHint = (tool: Tool) => {
    const first = props.controls.pending() === undefined;
    if (tool === 'new')
      return first
        ? t`Choose two free tiles for the new pair.`
        : t`Choose its partner or tap again to cancel.`;
    if (tool === 'portal')
      return first
        ? t`Choose the first portal.`
        : t`Choose its exit or tap the first portal to cancel.`;
    return first
      ? t`Tap two neighbors to add or remove their wall.`
      : t`Choose a neighbor or tap the same cell to cancel.`;
  };
  const singleHint = (tool: Tool) => {
    if (tool === 'hole')
      return t`Tap empty cells to cut them out of the board.`;
    if (tool === 'bridge')
      return props.board.hex
        ? t`Cross each bridge with three straight paths.`
        : t`Cross each bridge with two straight paths.`;
    if (missingPair(tool, props.board))
      return t`No pairs yet. Choose New pair, then tap two free tiles.`;
    if (tool === 'lock') {
      const label = props.selectedLabel;
      return t`Tap tiles in route order for pair ${label}. Tap a waypoint again to remove it.`;
    }
    if (tool === 'gate')
      return t`Tap an open tile to place a one-way gate, or tap an existing gate to rotate its arrow.`;
    if (tool === 'erase')
      return t`Tap a number to remove its pair, or a tile to erase its features and adjoining walls.`;
    return t`Drag a number or tap it, then tap a free tile to move it.`;
  };
  return () => {
    const tool = props.controls.tool();
    return tool === 'new' || tool === 'portal' || tool === 'wall'
      ? pairedHint(tool)
      : singleHint(tool);
  };
}
type TerrainToolsProps = {
  controls: ReturnType<typeof createTerrainTools>;
  board: NumberlinkDefinition;
  selectedLabel?: string | undefined;
  disabled: boolean;
};
function ToolHelp(props: { hint: string; pending: boolean }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.pending}
      fallback={
        <Details
          purpose="help"
          title={t`Tool instructions`}
          toggleTestId="numberlink-tool-help"
        >
          <Narrative purpose="body" testId="numberlink-tool-hint">
            {props.hint}
          </Narrative>
        </Details>
      }
    >
      <Narrative
        purpose="annotation"
        update="event"
        testId="numberlink-tool-hint"
      >
        {props.hint}
      </Narrative>
    </Show>
  );
}
export function TerrainTools(props: TerrainToolsProps): JSX.Element {
  const { t } = useLingui();
  const hint = toolHint(props);
  const tools = (): readonly { key: Tool; label: string }[] => [
    { key: 'pair', label: t`Move endpoints` },
    { key: 'new', label: t`New pair` },
    { key: 'wall', label: t`Wall` },
    { key: 'hole', label: t`Cutout` },
    { key: 'bridge', label: t`Bridge` },
    { key: 'portal', label: t`Portal pair` },
    { key: 'lock', label: t`Color waypoint` },
    { key: 'gate', label: t`One-way gate` },
    { key: 'erase', label: t`Erase` },
  ];
  return (
    <>
      <Choice
        purpose="mode"
        label={t`Tool`}
        options={tools().map((tool) => ({
          ...tool,
          testid: `numberlink-tool-${tool.key}`,
        }))}
        value={props.controls.tool()}
        disabled={props.disabled}
        change={props.controls.select}
        dataSet={{ testid: 'numberlink-tools' }}
      />
      <ToolHelp
        hint={hint()}
        pending={
          props.controls.pending() !== undefined ||
          missingPair(props.controls.tool(), props.board)
        }
      />
    </>
  );
}
