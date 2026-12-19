import {
  CellGridBoard,
  type CellGridCell,
} from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import { CellGridPalette } from '@pkgs/game-board-ui-client-ts/cell-grid-palette';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createMemo } from 'solid-js';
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
};
function swatch(symbol: string) {
  const art = artOf(symbol);
  return {
    tone: symbol === '#' ? ('occupied' as const) : ('open' as const),
    ...(art ? { art } : {}),
  };
}
/** Edit the symbols of a co-operative warehouse puzzle. */
export function DepotBuilder(props: Plan) {
  const { t } = useLingui();
  const names = useLegend();
  const width = () => props.rows[0]?.length ?? 0;
  const columns = () =>
    Array.from({ length: width() }, (_, i) => String.fromCharCode(65 + i));
  const cells = createMemo((): CellGridCell[] =>
    props.rows
      .join('')
      .split('')
      .map((symbol, i) => ({
        ...swatch(symbol),
        id: String(i),
        glyph: '',
        enabled: true,
        label:
          (columns()[i % width()] ?? '') +
          String(1 + Math.floor(i / width())) +
          ' ' +
          (names()[symbol] ?? ''),
      }))
  );
  return (
    <>
      <WarehouseCanvas>
        <CellGridBoard
          boardTheme="sokoban"
          label={t`Co-op draft`}
          testId="relay-draft"
          cellTestId={(id) => 'relay-cell-' + id}
          columnLabels={columns()}
          rowLabels={props.rows.map((_, i) => String(i + 1))}
          cells={cells()}
          onActivate={props.paint}
        />
      </WarehouseCanvas>
      <CellGridPalette
        boardTheme="sokoban"
        label={t`Paint with`}
        items={props.allowed.map((key) => ({
          key,
          label: names()[key] ?? key,
          ...swatch(key),
        }))}
        selected={props.tool}
        onSelect={props.choose}
        disabled={false}
      />
    </>
  );
}
