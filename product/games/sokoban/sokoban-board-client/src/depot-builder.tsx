import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { EditorWorkbench } from '@platform/ui-client/editor-workbench';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import {
  CellGridBoard,
  type CellGridCell,
} from '@product/game-board-ui-client/cell-grid-board';
import { CellGridPalette } from '@product/game-board-ui-client/cell-grid-palette';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { artOf, useLegend } from './depot';
import { WarehouseCanvas } from './workshop';

type Symbol =
  | ' '
  | '#'
  | '1'
  | '2'
  | '$'
  | 'H'
  | '~'
  | '.'
  | '0'
  | '9'
  | '!'
  | '|'
  | 'k'
  | 'D'
  | '%'
  | '>'
  | '<'
  | '^'
  | 'v'
  | '='
  | 'R'
  | 'B'
  | 'r'
  | 'b'
  | 'T'
  | 'G'
  | 'O'
  | 'o'
  | 'P'
  | 'p';
type Plan = {
  rows: readonly string[];
  allowed: readonly Symbol[];
  tool: Symbol;
  paint: (square: string) => void;
  choose: (tool: Symbol) => void;
  children: JSX.Element;
};
type PieceGroup = 'cargo' | 'doors' | 'floors' | 'rooms';

const EVERYDAY: readonly Symbol[] = [' ', '#', '1', '2', '$', '.'];
const GROUPS: readonly (readonly [PieceGroup, readonly Symbol[]])[] = [
  ['cargo', ['H', '~', 'R', 'r', 'B', 'b']],
  ['doors', ['!', '|', 'T', 'G', 'k', 'D', '0', '9']],
  ['floors', ['=', '%', '>', '<', '^', 'v']],
  ['rooms', ['O', 'o', 'P', 'p']],
];

function swatch(symbol: string) {
  const art = artOf(symbol);
  return {
    tone: symbol === '#' ? ('occupied' as const) : ('open' as const),
    ...(art ? { art } : {}),
  };
}

function Pieces(props: {
  plan: Plan;
  label: string;
  symbols: readonly Symbol[];
  testId?: string;
  grouped?: boolean;
}) {
  const names = useLegend();
  return (
    <CellGridPalette
      boardTheme="sokoban"
      label={props.label}
      items={props.symbols.map((key) => ({
        key,
        label: names()[key] ?? key,
        testid: `relay-tool-${key === ' ' ? 'floor' : key}`,
        ...swatch(key),
      }))}
      selected={props.plan.tool}
      onSelect={props.plan.choose}
      disabled={false}
      labelAlwaysShown={props.grouped === true}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    />
  );
}

function MorePieces(props: { plan: Plan }) {
  const { t } = useLingui();
  const names = useLegend();
  const headings = (): Readonly<Record<PieceGroup, string>> => ({
    cargo: t`Special crates and goals`,
    doors: t`Switches, doors and portals`,
    floors: t`Floors`,
    rooms: t`Rooms`,
  });
  const groups = createMemo(() => {
    const allowed = new Set<Symbol>(props.plan.allowed);
    return GROUPS.map(([key, symbols]) => ({
      key,
      symbols: symbols.filter((symbol) => allowed.has(symbol)),
    })).filter((group) => group.symbols.length > 0);
  });
  const title = () =>
    EVERYDAY.includes(props.plan.tool)
      ? t`More pieces`
      : t`More pieces · ${names()[props.plan.tool] ?? props.plan.tool}`;
  return (
    <Show when={groups().length > 0}>
      <Details
        purpose="alternatives"
        title={title()}
        toggleTestId="relay-more-pieces-toggle"
        dataSet={{ testid: 'relay-more-pieces' }}
      >
        <For each={groups()}>
          {(group) => (
            <Pieces
              plan={props.plan}
              label={headings()[group.key]}
              grouped
              symbols={group.symbols}
            />
          )}
        </For>
      </Details>
    </Show>
  );
}

function Draft(props: { plan: Plan }) {
  const { t } = useLingui();
  const names = useLegend();
  const width = () => props.plan.rows[0]?.length ?? 0;
  const columns = () => {
    const cols = width();
    assert.inRange(cols, 0, 128, 'depot draft width must be bounded');
    return Array.from({ length: cols }, (_, i) => String.fromCharCode(65 + i));
  };
  const rows = () => props.plan.rows.map((_, i) => String(i + 1));
  const cells = createMemo((): CellGridCell[] => {
    const cols = width();
    if (cols <= 0) return [];
    const colLabels = columns();
    const legend = names();
    const flat = props.plan.rows.join('');
    const out: CellGridCell[] = [];
    for (let i = 0; i < flat.length; i += 1) {
      const symbol = flat[i] ?? ' ';
      out.push({
        ...swatch(symbol),
        id: String(i),
        glyph: '',
        enabled: true,
        label:
          (colLabels[i % cols] ?? '') +
          String(1 + Math.floor(i / cols)) +
          ' ' +
          (legend[symbol] ?? ''),
      });
    }
    return out;
  });
  return (
    <WarehouseCanvas columns={columns()} rows={rows()}>
      <CellGridBoard
        boardTheme="sokoban"
        fill
        label={t`Co-op draft`}
        testId="relay-draft"
        cellTestId={(id) => 'relay-cell-' + id}
        coordinates={false}
        columnLabels={columns()}
        rowLabels={rows()}
        cells={cells()}
        onActivate={props.plan.paint}
      />
    </WarehouseCanvas>
  );
}

/**
 * Edit the symbols of a co-operative warehouse puzzle: the six everyday
 * pieces stay beside the board, the rest wait in named groups.
 */
export function DepotBuilder(props: Plan) {
  const { t } = useLingui();
  const everyday = () =>
    EVERYDAY.filter((symbol) => props.allowed.includes(symbol));
  return (
    <EditorWorkbench
      tools={
        <Pieces
          plan={props}
          label={t`Paint with`}
          symbols={everyday()}
          testId="relay-tools"
        />
      }
      canvas={<Draft plan={props} />}
      notes={
        <>
          <MorePieces plan={props} />
          {props.children}
        </>
      }
    />
  );
}
