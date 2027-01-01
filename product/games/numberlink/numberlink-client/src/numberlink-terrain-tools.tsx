import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { cellFromIndex } from '@product/numberlink-shared/numberlink-drawing-grid';
import { formatNotationCell } from '@product/numberlink-shared/numberlink-notation-records';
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
import { createSignal, onSettled, untrack } from 'solid-js';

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
function createToolPanel() {
  const [panel, setPanel] = createSignal<'tools' | 'options' | null>(null);
  const [adjusting, setAdjusting] = createSignal(false);
  const optionsAction = useContinuation();
  const moreAction = useContinuation();
  const reveal = () => {
    setAdjusting(true);
    onSettled(() => {
      setAdjusting(false);
    });
  };
  const toggle = (next: 'tools' | 'options') => {
    const moveActions = next === 'options' || panel() === 'options';
    setPanel((open) => (open === next ? null : next));
    if (moveActions) {
      (next === 'options' ? optionsAction : moreAction).resume();
    }
    reveal();
  };
  return {
    expanded: () => panel() === 'tools',
    options: () => panel() === 'options',
    optionsAction,
    moreAction,
    adjusting,
    reveal,
    toggleMore: () => toggle('tools'),
    toggleOptions: () => toggle('options'),
    closePanel: () => setPanel(null),
  };
}

function createToolSelection(board: () => NumberlinkDefinition | null) {
  const [tool, setTool] = createSignal<Tool>(
    untrack(board)?.pairs.length === 0 ? 'new' : 'pair'
  );
  const panel = createToolPanel();
  const afterPlacement = (accepted: boolean) => {
    if (accepted) panel.closePanel();
  };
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
  return {
    tool,
    pending,
    select,
    setAnchor,
    ...panel,
    afterPlacement,
  };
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
  const { setAnchor, afterPlacement, ...controls } = createToolSelection(board);
  const { tool, pending, select } = controls;
  const cancel = () => setAnchor(null);
  const shape = shapeControl(board, change, cancel);
  const wrap = wrapControl(board, change, cancel);
  const refusal = () =>
    tool() === 'wall'
      ? t`Choose two neighboring playable cells.`
      : tool() === 'gate'
        ? t`Pick a tile between two open cells.`
        : t`Choose an empty cell without features.`;
  const place = (index: number) => {
    const current = board();
    if (!current) return;
    if (missingPair(tool(), current)) return;
    if (tool() === 'pair') {
      placePair(index);
      return;
    }
    assert.positiveInteger(
      current.width,
      'numberlink board width must be a positive integer'
    );
    const cell = (i: number) => cellFromIndex(current.width, i);
    const first = pending();
    const refusalForTile = () => {
      if (first === undefined) return t`Choose a free tile.`;
      const at = formatNotationCell(cell(first));
      return t`Pick a free tile. ${at} or Esc cancels.`;
    };
    if (invalidPair(tool(), current, cell(index))) {
      change(null, refusalForTile());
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
    afterPlacement(change(checked(next), refusal()));
  };
  return { ...controls, shape, wrap, place };
}

function toolHint(props: {
  controls: ReturnType<typeof createTerrainTools>;
  board: NumberlinkDefinition;
  selectedLabel?: string | undefined;
}) {
  const { t } = useLingui();
  const instructions = {
    new: () => t`Choose two free tiles for the new pair.`,
    portal: () => t`Choose two free tiles to link the portals.`,
    wall: () => t`Tap two neighbors to add or remove their wall.`,
    hole: () => t`Tap empty cells to cut them out of the board.`,
    bridge: () =>
      props.board.hex
        ? t`Cross each bridge with three straight paths.`
        : t`Cross each bridge with two straight paths.`,
    lock: () => {
      const label = props.selectedLabel;
      return t`Tap tiles in route order for pair ${label}. Tap a waypoint again to remove it.`;
    },
    gate: () =>
      t`Tap an open tile to place a one-way gate, or tap an existing gate to rotate its arrow.`,
    erase: () =>
      t`Tap a number to remove its pair, or a tile to erase its features and adjoining walls.`,
    pair: () => t`Drag a number or tap it, then tap a free tile to move it.`,
  };
  return () => {
    const tool = props.controls.tool();
    return missingPair(tool, props.board)
      ? t`No pairs yet. Choose New pair, then tap two free tiles.`
      : instructions[tool]();
  };
}
type ToolControls = ReturnType<typeof createTerrainTools>;

export function ToolActions(props: {
  controls: ToolControls;
  board: NumberlinkDefinition;
  selectedLabel?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const hint = toolHint(props);
  return (
    <Section purpose="tools">
      <Details
        purpose="help"
        title={t`Tool instructions`}
        toggleTestId="numberlink-tool-help"
      >
        <Narrative purpose="body" testId="numberlink-tool-hint">
          {hint()}
        </Narrative>
      </Details>
      <Action
        purpose="support"
        scope="item"
        label={props.controls.expanded() ? t`Fewer tools` : t`More tools`}
        expanded={props.controls.expanded()}
        continuation={props.controls.moreAction}
        run={props.controls.toggleMore}
        dataSet={{ testid: 'numberlink-more-tools' }}
      />
      <Action
        purpose="alternative"
        scope="item"
        label={props.controls.options() ? t`Done` : t`Board options`}
        expanded={props.controls.options()}
        continuation={props.controls.optionsAction}
        run={props.controls.toggleOptions}
        dataSet={{ testid: 'numberlink-options-toggle' }}
      />
    </Section>
  );
}

export function TerrainTools(props: {
  controls: ToolControls;
  disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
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
  const visible = (key: Tool) =>
    props.controls.expanded() ||
    key === props.controls.tool() ||
    key === 'pair' ||
    key === 'new' ||
    key === 'erase';
  return (
    <Choice
      purpose="mode"
      accessibleName={t`Tool`}
      labelledByHeading
      options={tools()
        .filter(({ key }) => visible(key))
        .map((tool) => ({
          ...tool,
          testid: `numberlink-tool-${tool.key}`,
        }))}
      value={props.controls.tool()}
      disabled={props.disabled}
      change={props.controls.select}
      dataSet={{ testid: 'numberlink-tools' }}
    />
  );
}
