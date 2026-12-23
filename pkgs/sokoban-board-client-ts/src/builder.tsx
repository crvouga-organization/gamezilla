import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  CellGridBoard,
  type CellGridCell,
} from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import {
  CellGridPalette,
  type CellGridPaletteItem,
} from '@pkgs/game-board-ui-client-ts/cell-grid-palette';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EditorWorkbench } from '@pkgs/ui-root-client-ts/editor-workbench';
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

function ToolPalette(input: { model: Build }) {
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
      items={input.model.tools.map((tool) => ({
        key: tool,
        label: names()[tool],
        testid: `sokoban-tool-${tool}`,
        ...SWATCHES[tool],
      }))}
      selected={input.model.chosen}
      onSelect={(tool) => input.model.choose(tool)}
      disabled={input.model.disabled}
      dataSet={{ testid: 'sokoban-tools' }}
    />
  );
}

function Board(input: { model: Build }) {
  const { t } = useLingui();
  const columns = () => {
    const width = input.model.board.width;
    assert.inRange(width, 0, 128, 'sokoban board width must be bounded');
    return Array.from({ length: width }, (_, x) => String.fromCharCode(65 + x));
  };
  const rows = () => {
    const height = input.model.board.height;
    assert.inRange(height, 0, 128, 'sokoban board height must be bounded');
    return Array.from({ length: height }, (_, y) => String(y + 1));
  };
  const cells = createMemo((): readonly CellGridCell[] =>
    input.model.board.squares.map((square, index) => ({
      id: input.model.words.name(cellOf(input.model.board, index)),
      ...pieceOf(input.model.board, index),
      label: squareLabel(
        input.model.board,
        input.model.board,
        index,
        input.model.words
      ),
      tone:
        square === 'wall'
          ? 'occupied'
          : square === 'outside'
            ? 'quiet'
            : 'open',
      enabled: !input.model.disabled,
    }))
  );
  return (
    <WarehouseCanvas>
      <CellGridBoard
        boardTheme="sokoban"
        fill
        label={t`Sokoban board being built`}
        testId="sokoban-editor-board"
        cellTestId={(id) => `sokoban-square-${id}`}
        columnLabels={columns()}
        rowLabels={rows()}
        cells={cells()}
        onActivate={input.model.edit}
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
