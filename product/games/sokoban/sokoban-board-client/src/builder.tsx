import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { EditorWorkbench } from '@platform/ui-client/editor-workbench';
import {
  CellGridBoard,
  type CellGridCell,
} from '@product/game-board-ui-client/cell-grid-board';
import {
  CellGridPalette,
  type CellGridPaletteItem,
} from '@product/game-board-ui-client/cell-grid-palette';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { warehouseArt } from './piece';
import {
  cellOf,
  type SokobanBoard,
  type SokobanSquare,
  sameCell,
  squareLabel,
  type Words,
} from './tiles';
import { WarehouseCanvas, WarehouseWorkshop } from './workshop';

type SokobanTool =
  | SokobanSquare
  | 'worker'
  | 'crate'
  | 'remove-crate'
  | 'erase';
type Build = {
  board: SokobanBoard;
  words: Words;
  disabled: boolean;
  tools: readonly SokobanTool[];
  chosen: SokobanTool;
  choose: (tool: SokobanTool) => void;
  edit: (square: string) => void;
  children: JSX.Element;
};
function pieceOf(
  board: SokobanBoard,
  index: number
): Pick<CellGridCell, 'art' | 'glyph' | 'identity'> {
  const cell = cellOf(board, index);
  const square = board.squares[index];
  if (board.worker !== null && sameCell(board.worker, cell))
    return { art: warehouseArt.actor, glyph: '☻', identity: 'three' };
  if (board.crates.some((crate) => sameCell(crate, cell)))
    return square === 'goal'
      ? { art: warehouseArt.settled, glyph: '▣', identity: 'two' }
      : { art: warehouseArt.object, glyph: '▢', identity: 'one' };
  if (square === 'goal')
    return { glyph: '', art: warehouseArt.goal, identity: 'four' };
  return { glyph: square === 'outside' ? '·' : '', identity: undefined };
}

const SWATCHES: Readonly<
  Record<SokobanTool, Omit<CellGridPaletteItem<SokobanTool>, 'key' | 'label'>>
> = {
  wall: { tone: 'occupied' },
  floor: { tone: 'open' },
  goal: { tone: 'open', art: warehouseArt.goal, identity: 'four' },
  outside: { tone: 'quiet', glyph: '·' },
  worker: {
    tone: 'open',
    art: warehouseArt.actor,
    glyph: '☻',
    identity: 'three',
  },
  crate: {
    tone: 'open',
    art: warehouseArt.object,
    glyph: '▢',
    identity: 'one',
  },
  'remove-crate': { tone: 'open', glyph: '−', identity: 'one' },
  erase: { tone: 'open', glyph: '✕' },
};

function ToolPalette({ model: props }: { model: Build }) {
  const { t } = useLingui();
  const names = (): Readonly<Record<SokobanTool, string>> => ({
    wall: t`Wall`,
    floor: t`Floor`,
    goal: t`Goal`,
    outside: t`Outside`,
    worker: t`Worker`,
    crate: t`Crate`,
    'remove-crate': t`Lift crate`,
    erase: t`Erase`,
  });
  return (
    <CellGridPalette
      label={t`Tool`}
      boardTheme="sokoban"
      items={props.tools.map((tool) => ({
        key: tool,
        label: names()[tool],
        testid: `sokoban-tool-${tool}`,
        ...SWATCHES[tool],
      }))}
      selected={props.chosen}
      onSelect={(tool) => props.choose(tool)}
      disabled={props.disabled}
      dataSet={{ testid: 'sokoban-tools' }}
    />
  );
}

function Board({ model: props }: { model: Build }) {
  const { t } = useLingui();
  const columns = () => {
    const width = props.board.width;
    assert.inRange(width, 0, 128, 'sokoban board width must be bounded');
    return Array.from({ length: width }, (_, x) => String.fromCharCode(65 + x));
  };
  const rows = () => {
    const height = props.board.height;
    assert.inRange(height, 0, 128, 'sokoban board height must be bounded');
    return Array.from({ length: height }, (_, y) => String(y + 1));
  };
  const cells = createMemo((): readonly CellGridCell[] =>
    props.board.squares.map((square, index) => ({
      id: props.words.name(cellOf(props.board, index)),
      ...pieceOf(props.board, index),
      label: squareLabel(props.board, props.board, index, props.words),
      tone:
        square === 'wall'
          ? 'occupied'
          : square === 'outside'
            ? 'quiet'
            : 'open',
      enabled: !props.disabled,
    }))
  );
  return (
    <WarehouseCanvas columns={columns()} rows={rows()}>
      <CellGridBoard
        boardTheme="sokoban"
        fill
        label={t`Sokoban board being built`}
        testId="sokoban-editor-board"
        cellTestId={(id) => `sokoban-square-${id}`}
        coordinates={false}
        columnLabels={columns()}
        rowLabels={rows()}
        cells={cells()}
        onActivate={props.edit}
      />
    </WarehouseCanvas>
  );
}

/** Author a puzzle using legal editing operations and validation feedback. */
export function WarehouseBuilder(props: Build) {
  return (
    <WarehouseWorkshop>
      <EditorWorkbench
        tools={<ToolPalette model={props} />}
        canvas={<Board model={props} />}
        notes={props.children}
      />
    </WarehouseWorkshop>
  );
}
