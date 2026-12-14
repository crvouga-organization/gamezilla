import { t } from '@lingui/core/macro';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { DiscDropBoard } from './disc-drop-board';

const COLUMNS = 7;
const ROWS = 6;
type LinePosition = {
  readonly board: readonly (0 | 1 | 2)[];
  readonly turn: 1 | 2;
  readonly result: 0 | 1 | 2 | 3;
  readonly winning: readonly number[];
};
type TurnProps = {
  game: LinePosition;
  revision: string;
  latest: number | undefined;
  control:
    | { kind: 'observe' }
    | {
        kind: 'confirm' | 'play';
        drawOffered: boolean;
        commit: (column: number) => void;
      };
  preferences: { lastDisc: boolean; followDrops: boolean };
  suggested?: string | null | undefined;
  onAim?: ((column: number) => void) | undefined;
  onRefuseDrop?: ((column: number) => void) | undefined;
  testId: string;
};
function boardPrompt(
  finished: boolean,
  interactive: boolean,
  drawToAnswer: boolean,
  confirming: boolean
): string {
  if (finished || !interactive) return '';
  if (confirming) return t`Pick a column, then select it again to drop`;
  return drawToAnswer
    ? t`Drop a disc to decline and play on`
    : t`Pick a column to drop your disc`;
}

function previewPromptText(
  column: number,
  confirming: boolean,
  chosen: number | null
): string {
  if (!confirming) return t`Drop in column ${column + 1}`;
  return chosen === column
    ? t`Select column ${column + 1} again to drop`
    : t`Choose column ${column + 1}`;
}

function keyboardHelpText(playable: boolean): string {
  return playable
    ? t`Left/Right to choose · Enter or Space drops`
    : t`Left/Right to inspect columns`;
}

function cellLabelText(
  game: LinePosition,
  column: number,
  row: number,
  disc: number
): string {
  const identity =
    disc === 1 ? t`Red circle` : disc === 2 ? t`Yellow diamond` : t`Empty`;
  return game.winning.includes(row * 7 + column)
    ? t`Column ${column + 1}, row ${row + 1}: ${identity}, winning disc`
    : t`Column ${column + 1}, row ${row + 1}: ${identity}`;
}

function columnLabelText(
  column: number,
  occupied: number,
  full: boolean,
  action: 'drop' | 'choose' | 'confirm' | null
): string {
  if (full) return t`Column ${column + 1}, full`;
  if (action === 'drop')
    return t`Drop in column ${column + 1}, ${occupied} of 6 occupied`;
  if (action === 'choose')
    return t`Choose column ${column + 1}, ${occupied} of 6 occupied`;
  if (action === 'confirm')
    return t`Drop in column ${column + 1} to confirm, ${occupied} of 6 occupied`;
  return t`Column ${column + 1}, ${occupied} of 6 occupied`;
}

function createColumnChoice(args: {
  readonly position: () => string;
  readonly confirming: () => boolean;
  readonly interactive: () => boolean;
  readonly onDrop: (column: number) => void;
  readonly onChoose?: ((column: number) => void) | undefined;
}) {
  const [pick, setPick] = createSignal<{
    position: string;
    column: number;
  } | null>(null);
  const chosen = (): number | null => {
    const held = pick();
    return held !== null &&
      held.position === args.position() &&
      args.confirming() &&
      args.interactive()
      ? held.column
      : null;
  };
  const drop = (column: number): void => {
    if (args.confirming() && chosen() !== column) {
      setPick({ position: args.position(), column });
      args.onChoose?.(column);
      return;
    }
    setPick(null);
    args.onDrop(column);
  };
  return { chosen, drop };
}

function createTurn(props: TurnProps) {
  const confirming = () => props.control.kind === 'confirm';
  const game = () => props.game;
  const playable = () =>
    props.control.kind !== 'observe' && game().result === 0;
  const choice = createColumnChoice({
    position: () => props.revision,
    confirming,
    interactive: playable,
    onDrop: (column) => {
      if (props.control.kind !== 'observe') props.control.commit(column);
    },
    onChoose: (column) => props.onAim?.(column),
  });
  const action = (column: number) => {
    if (choice.chosen() === column) return 'confirm';
    if (!playable()) return null;
    return confirming() ? 'choose' : 'drop';
  };
  const columnLabel = (column: number, occupied: number, full: boolean) => {
    const label = columnLabelText(column, occupied, full, action(column));
    return props.suggested === String(column)
      ? t`Suggested move. ${label}`
      : label;
  };
  return { confirming, game, playable, choice, columnLabel };
}

/** Show a four-in-line turn and deliver the chosen legal column to the game. */
export function FourInLine(props: TurnProps): JSX.Element {
  const view = createTurn(props);
  const { game, choice } = view;

  return (
    <DiscDropBoard
      testId={props.testId}
      columnTestId={(column) => `${props.testId}-column-${column + 1}`}
      cells={game().board}
      columns={COLUMNS}
      rows={ROWS}
      active={game().turn}
      winning={game().winning}
      lastCell={props.preferences.lastDisc ? props.latest : undefined}
      chosen={
        choice.chosen() ?? (props.suggested ? Number(props.suggested) : null)
      }
      animated={props.preferences.followDrops}
      interactive={view.playable()}
      finished={game().result !== 0}
      label={t`Connect Four board, seven columns and six rows`}
      prompt={boardPrompt(
        game().result !== 0,
        props.control.kind !== 'observe',
        props.control.kind !== 'observe' && props.control.drawOffered,
        view.confirming()
      )}
      previewPrompt={(column) =>
        previewPromptText(column, view.confirming(), choice.chosen())
      }
      fullColumnPrompt={(column) =>
        t`Column ${column + 1} is full. Choose another column.`
      }
      keyboardHelp={keyboardHelpText(view.playable())}
      cellLabel={(column, row, disc) =>
        cellLabelText(game(), column, row, disc)
      }
      columnLabel={view.columnLabel}
      onAim={props.onAim}
      onRefuseDrop={props.onRefuseDrop}
      onDrop={choice.drop}
    />
  );
}
