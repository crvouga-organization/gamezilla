import { t } from '@lingui/core/macro';
import { createSteadySignal } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import ratings from './column-ratings.module.css';
import { DiscDropBoard, type DiscFocusRequest } from './disc-drop-board';

export type { DiscFocusRequest };

const DEFAULT_COLUMNS = 7;
const DEFAULT_ROWS = 6;

type LinePosition = {
  readonly board: readonly (0 | 1 | 2)[];
  readonly columns?: number | undefined;
  readonly rows?: number | undefined;
  readonly connect?: number | undefined;
  readonly turn: 1 | 2;
  readonly result: 0 | 1 | 2 | 3;
  readonly winning: readonly number[];
  readonly otherLine?: readonly number[] | undefined;
};

type TurnProps = {
  game: LinePosition;
  focusRequest?: DiscFocusRequest | undefined;
  revision: string;
  latest: number | undefined;
  popMode?: boolean | undefined;
  poppableColumns?: readonly number[] | undefined;
  control:
    | { kind: 'observe' }
    | {
        kind: 'confirm' | 'play';
        drawOffered: boolean;
        commit: (column: number) => void;
      };
  preferences: { lastDisc: boolean; followDrops: boolean };
  /** Mark every column that can take a disc while the person's drop is awaited. */
  dropMarkers?: boolean | undefined;
  suggested?: string | null | undefined;
  onAim?: ((column: number) => void) | undefined;
  onRefuseDrop?: ((column: number) => void) | undefined;
  testId: string;
};

function boardPrompt(
  finished: boolean,
  interactive: boolean,
  options: {
    readonly drawToAnswer: boolean;
    readonly confirming: boolean;
    readonly popMode: boolean;
  }
): string {
  if (finished || !interactive) return '';
  if (options.popMode)
    return options.confirming
      ? t`Select a column twice to pop`
      : t`Pick a column to pop your bottom disc`;
  if (options.confirming) return t`Select a column twice to drop`;
  return options.drawToAnswer
    ? t`Drop a disc to decline and play on`
    : t`Pick a column to drop your disc`;
}

function previewPromptText(
  column: number,
  confirming: boolean,
  chosen: number | null,
  popMode: boolean
): string {
  if (popMode) {
    if (!confirming) return t`Pop from column ${column + 1}`;
    return chosen === column
      ? t`Select column ${column + 1} again to pop`
      : t`Choose column ${column + 1} to pop`;
  }
  if (!confirming) return t`Drop in column ${column + 1}`;
  return chosen === column
    ? t`Select column ${column + 1} again to drop`
    : t`Choose column ${column + 1}`;
}

function keyboardHelpText(
  playable: boolean,
  popMode: boolean,
  confirming: boolean,
  columns: number
): string {
  if (!playable) return t`1–${columns} or Left/Right to inspect columns`;
  if (confirming)
    return t`1–${columns} or Left/Right to choose · Enter or Space twice to confirm`;
  return popMode
    ? t`1–${columns} or Left/Right to choose · Enter or Space pops`
    : t`1–${columns} or Left/Right to choose · Enter or Space drops`;
}

function cellLabelText(
  game: LinePosition,
  column: number,
  row: number,
  disc: number
): string {
  const columns = game.columns ?? DEFAULT_COLUMNS;
  const identity =
    disc === 1 ? t`Red circle` : disc === 2 ? t`Yellow diamond` : t`Empty`;
  const cell = row * columns + column;
  if (game.otherLine?.includes(cell))
    return t`Column ${column + 1}, row ${row + 1}: ${identity}, other completed line`;
  return game.winning.includes(cell)
    ? t`Column ${column + 1}, row ${row + 1}: ${identity}, winning disc`
    : t`Column ${column + 1}, row ${row + 1}: ${identity}`;
}

type ColumnAction = 'play' | 'choose' | 'confirm' | null;

function popColumnLabel(
  column: number,
  canPop: boolean,
  action: ColumnAction
): string {
  if (!canPop) return t`Column ${column + 1}, no disc to pop`;
  if (action === 'choose')
    return t`Choose column ${column + 1} to pop your bottom disc`;
  if (action === 'confirm')
    return t`Pop bottom disc from column ${column + 1} to confirm`;
  return t`Pop bottom disc from column ${column + 1}`;
}

function dropColumnLabel(
  column: number,
  occupied: number,
  rows: number,
  state: {
    readonly full: boolean;
    readonly action: ColumnAction;
  }
): string {
  if (state.full) return t`Column ${column + 1}, full`;
  if (state.action === 'play')
    return t`Drop in column ${column + 1}, ${occupied} of ${rows} occupied`;
  if (state.action === 'choose')
    return t`Choose column ${column + 1}, ${occupied} of ${rows} occupied`;
  if (state.action === 'confirm')
    return t`Drop in column ${column + 1} to confirm, ${occupied} of ${rows} occupied`;
  return t`Column ${column + 1}, ${occupied} of ${rows} occupied`;
}

function boardAccessibleLabel(
  columns: number,
  rows: number,
  connect: number
): string {
  if (columns === 7 && rows === 6 && connect === 4)
    return t`Connect Four board, seven columns and six rows`;
  if (connect === 5)
    return t`Connect Five board, ${columns} columns and ${rows} rows`;
  return t`Connect Four board, ${columns} columns and ${rows} rows`;
}

function createColumnChoice(args: {
  readonly position: () => string;
  readonly confirming: () => boolean;
  readonly interactive: () => boolean;
  readonly onDrop: (column: number) => void;
  readonly onChoose?: ((column: number) => void) | undefined;
}) {
  const [chosen, setPick] = createSteadySignal(
    () => (args.interactive() && args.confirming() ? args.position() : null),
    (): number | null => null
  );
  const drop = (column: number): void => {
    if (args.confirming() && chosen() !== column) {
      setPick(column);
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
  const columns = () => game().columns ?? DEFAULT_COLUMNS;
  const rows = () => game().rows ?? DEFAULT_ROWS;
  const connect = () => game().connect ?? 4;
  const popMode = () => props.popMode === true;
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
  const action = (column: number): ColumnAction => {
    if (choice.chosen() === column) return 'confirm';
    if (!playable()) return null;
    return confirming() ? 'choose' : 'play';
  };
  const columnLabel = (column: number, occupied: number, full: boolean) => {
    const suggested = props.suggested === String(column);
    const label =
      popMode() && (playable() || suggested)
        ? popColumnLabel(
            column,
            props.poppableColumns?.includes(column) === true,
            action(column)
          )
        : dropColumnLabel(column, occupied, rows(), {
            full: popMode() ? occupied === rows() : full,
            action: action(column),
          });
    return suggested ? t`Suggested move. ${label}` : label;
  };
  return {
    confirming,
    game,
    columns,
    rows,
    connect,
    popMode,
    playable,
    choice,
    columnLabel,
    fullColumnPrompt: (column: number) =>
      popMode()
        ? t`Column ${column + 1} has none of your discs at the bottom.`
        : t`Column ${column + 1} is full. Choose another column.`,
    keyboardHelp: () =>
      keyboardHelpText(playable(), popMode(), confirming(), columns()),
  };
}

/** Show a connect-in-line turn and deliver the chosen legal column to the game. */
export function FourInLine(props: TurnProps): JSX.Element {
  const view = createTurn(props);
  const { game, choice } = view;
  const suggestion = () =>
    props.suggested ? Number(props.suggested) : undefined;

  return (
    <DiscDropBoard
      focusRequest={props.focusRequest}
      testId={props.testId}
      columnTestId={(column) => `${props.testId}-column-${column + 1}`}
      cells={game().board}
      columns={view.columns()}
      rows={view.rows()}
      connect={view.connect()}
      active={game().turn}
      winning={game().winning}
      otherLine={game().otherLine}
      popMode={view.popMode()}
      poppableColumns={props.poppableColumns}
      lastCell={props.preferences.lastDisc ? props.latest : undefined}
      chosen={choice.chosen()}
      confirming={view.confirming() && view.playable()}
      dropMarkers={props.dropMarkers}
      numbered
      reviewColumn={suggestion()}
      animated={props.preferences.followDrops}
      interactive={view.playable()}
      finished={game().result !== 0}
      label={boardAccessibleLabel(view.columns(), view.rows(), view.connect())}
      prompt={boardPrompt(
        game().result !== 0,
        props.control.kind !== 'observe',
        {
          drawToAnswer:
            props.control.kind !== 'observe' && props.control.drawOffered,
          confirming: view.confirming(),
          popMode: view.popMode(),
        }
      )}
      previewPrompt={(column) =>
        previewPromptText(
          column,
          view.confirming(),
          choice.chosen(),
          view.popMode()
        )
      }
      fullColumnPrompt={view.fullColumnPrompt}
      keyboardHelp={view.keyboardHelp()}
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

/**
 * Shows move estimates alongside the turn status supplied as children.
 * Each choice pairs a short column label with a 0–100 meter that announces
 * the full label and result. An empty list shows only the turn status.
 */
export function ColumnRatings(props: {
  children: JSX.Element;
  choices: readonly {
    label: string;
    short: string;
    value: number;
    result: string;
  }[];
}): JSX.Element {
  return (
    <div class={ratings['panel']}>
      {props.children}
      <Show when={props.choices.length > 0}>
        <div
          class={ratings['chart']}
          aria-label={t`Move estimates`}
          role="group"
        >
          <For each={props.choices}>
            {(choice) => (
              <div
                class={ratings['choice']}
                title={choice.label + ' · ' + choice.result}
              >
                <meter
                  min={0}
                  max={100}
                  value={choice.value}
                  aria-label={choice.label}
                  aria-valuetext={
                    choice.result + ' · ' + String(choice.value) + '/100'
                  }
                />
                <span>{choice.short}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
