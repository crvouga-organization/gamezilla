import { createSteadyEffect } from '@platform/clock-client/steady';
import { formatOrdinal } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Avatar } from '@platform/ui-client/avatar';
import { Badge } from '@platform/ui-client/badge';
import { iconPixels } from '@platform/ui-client/create-icon';
import { VictoryArt } from '@platform/ui-client/illustration';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { componentId, dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  For,
  Show,
  useContext,
} from 'solid-js';

import { GameStat } from '../game-stat/index';

/**
 * Game over: how it ended, who placed where, and the numbers of a solo run.
 *
 * - `GameResultHeadline`: the outcome in the `displayXl` style ("You win",
 *   "You came 2nd", "Erin wins") and an optional caption line (the reason).
 * - `GameStandings`: one to eight players in finishing order, as an ordered
 *   list in a panel. Each row: the place ("1st", supplied or computed from
 *   `place`), a trophy beside a winner's place unless everyone tied,
 *   avatar, name (truncated), score in the `stat` style and an optional
 *   readiness tag ("Ready", "Not ready"). The viewer's row is the soft
 *   tint with the accent bar at its start edge, and `aria-current`.
 * - `GameStatTiles`: a grid of `GameStat` tiles for a solo game's numbers.
 *
 * Every word is the caller's.
 */
export function GameResultHeadline(props: {
  title: JSX.Element;
  /** One line under the headline: the reason, a rating change. */
  caption?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      class="box gap-2 min-w-0"
      {...dataAttrs({ component: 'GameResultHeadline', ...props.dataSet })}
    >
      <h2 class="text textDisplayXl">{props.title}</h2>
      <Show when={props.caption}>
        <p class="text textBody text-text-secondary">{props.caption}</p>
      </Show>
    </div>
  );
}

type GameStandingReadiness = { label: JSX.Element; ready: boolean };

export type GameStandingRow = {
  id: string;
  place: number;
  ordinal?: string | undefined;
  name: string;
  avatar?: JSX.Element;
  score?: string | null | undefined;
  readiness?: GameStandingReadiness | null | undefined;
  you?: boolean | undefined;
  testId?: string | undefined;
};

export type GameStandingsProps = {
  /** One to eight rows; shown in order of `place`. */
  rows: readonly GameStandingRow[];
  /** Names the list (`Standings`). */
  'aria-label': string;
  /** What the score is, for a listener (`Points`). */
  scoreLabel?: string | null | undefined;
  /** Nobody won: the places are where the game stood, so none gets a trophy. */
  unfinished?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const STANDING_AVATAR_SIZE = 'sm';

function StandingScore(props: {
  score: string;
  label: string | null | undefined;
}): JSX.Element {
  return (
    <span class="text textStat textNumeral shrink-0 whitespace-nowrap">
      <Show when={props.label}>
        {(label) => <VisuallyHidden>{`${label()} `}</VisuallyHidden>}
      </Show>
      {props.score}
    </span>
  );
}

const STANDING_TROPHY_SIZE = 20;

function StandingPlace(props: {
  row: GameStandingRow;
  locale: string;
  winner: boolean;
  you: boolean;
}): JSX.Element {
  return (
    <span
      class={[
        'text textLabel textNumeral inline-flex items-center gap-1 min-w-12 shrink-0',
        {
          'text-reward': props.winner,
          'text-on-primary-soft': props.you && !props.winner,
        },
      ]}
    >
      {props.row.ordinal ?? formatOrdinal(props.row.place, props.locale)}
      <Show when={props.winner}>
        <VictoryArt size={iconPixels(STANDING_TROPHY_SIZE)} />
      </Show>
    </span>
  );
}

function StandingAvatar(props: {
  avatar: GameStandingRow['avatar'];
}): JSX.Element {
  return (
    <span class="box shrink-0" aria-hidden="true">
      <Show
        when={props.avatar}
        fallback={<Avatar size={STANDING_AVATAR_SIZE} />}
      >
        {props.avatar}
      </Show>
    </span>
  );
}

function StandingRow(props: {
  row: GameStandingRow;
  scoreLabel: string | null | undefined;
  ranked: boolean;
}): JSX.Element {
  const { i18n } = useLingui();
  const winner = (): boolean => props.ranked && props.row.place === 1;
  const you = (): boolean => props.row.you === true;
  return (
    <li
      class="panelItem"
      aria-current={you() ? 'true' : undefined}
      data-component={componentId('GameStandingRow')}
      data-place={String(props.row.place)}
      data-you={you() ? 'true' : undefined}
      data-testid={props.row.testId}
    >
      <div
        class={[
          'box flex-row items-center gap-3 pe-4 ps-3 py-2 min-h-14 border-s-4 border-transparent',
          { 'bg-tint-subtle border-s-tint': you() },
        ]}
      >
        <StandingPlace
          row={props.row}
          locale={i18n().locale}
          winner={winner()}
          you={you()}
        />
        <StandingAvatar avatar={props.row.avatar} />
        <span
          class={[
            'text textLabel flex-1 min-w-0 truncate',
            { 'text-on-primary-soft': you() },
          ]}
        >
          {props.row.name}
        </span>
        <Show when={props.row.readiness}>
          {(readiness) => (
            <Badge
              label={readiness().label}
              intent={readiness().ready ? 'success' : 'neutral'}
            />
          )}
        </Show>
        <Show when={props.row.score}>
          {(score) => (
            <StandingScore score={score()} label={props.scoreLabel} />
          )}
        </Show>
      </div>
    </li>
  );
}

export function GameStandings(props: GameStandingsProps): JSX.Element {
  const rows = createMemo(() =>
    [...props.rows].sort((a, b) => a.place - b.place)
  );
  const ranked = createMemo(
    () => props.unfinished !== true && rows().some((row) => row.place !== 1)
  );
  return (
    <ol
      class="panel"
      aria-label={props['aria-label']}
      data-rows-3plus={rows().length >= 3 ? 'true' : undefined}
      {...dataAttrs({ component: 'GameStandings', ...props.dataSet })}
    >
      <For each={rows()}>
        {(row) => (
          <StandingRow
            row={row}
            scoreLabel={props.scoreLabel}
            ranked={ranked()}
          />
        )}
      </For>
    </ol>
  );
}

type GameStatTile = {
  id: string;
  label: JSX.Element;
  value: JSX.Element;
  detail?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export function GameStatTiles(props: {
  tiles: readonly GameStatTile[];
  /** Names the group of numbers. */
  'aria-label'?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <ul
      class="grid grid-cols-2 sm:grid-cols-3 gap-2"
      aria-label={props['aria-label']}
      {...dataAttrs({ component: 'GameStatTiles', ...props.dataSet })}
    >
      <For each={props.tiles}>
        {(tile) => (
          <li
            class="card min-w-0"
            data-stat={tile.id}
            {...dataAttrs(tile.dataSet)}
          >
            <GameStat
              label={tile.label}
              value={tile.value}
              detail={tile.detail}
            />
          </li>
        )}
      </For>
    </ul>
  );
}

import styles from './game-result-players.module.css';

export type GameResultPlayer = {
  readonly id: string;
  readonly name: JSX.Element;
  readonly avatar: JSX.Element;
  readonly score: string;
  readonly winner: boolean;
  readonly detail?: JSX.Element | undefined;
};

function ResultPlayer(props: { readonly player: GameResultPlayer }) {
  return (
    <li
      class={styles['player']}
      data-winner={props.player.winner ? 'true' : undefined}
    >
      <span class={styles['avatar']} aria-hidden="true">
        {props.player.avatar}
      </span>
      <span class={`text textLabel ${styles['name']}`}>
        {props.player.name}
      </span>
      <Show when={props.player.detail}>{props.player.detail}</Show>
    </li>
  );
}

/**
 * `GameResultPlayers` -- the two sides of a finished game, face to face:
 * each one's picture and name, the winner's ringed in gold, with the score
 * between them. Three players or more take `GameStandings`.
 *
 * @example
 * ```tsx
 * <GameResultPlayers aria-label="Players" players={[
 *   { id: 'a', name: 'Avery', avatar: <Avatar size="lg" />, score: '1', winner: true },
 *   { id: 'b', name: 'Bob', avatar: <Avatar size="lg" />, score: '0', winner: false },
 * ]} />
 * ```
 */
export function GameResultPlayers(props: {
  readonly players: readonly [GameResultPlayer, GameResultPlayer];
  readonly 'aria-label': string;
  readonly dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <ul
      class={styles['players']}
      aria-label={props['aria-label']}
      {...dataAttrs({ component: 'GameResultPlayers', ...props.dataSet })}
    >
      <ResultPlayer player={props.players[0]} />
      <li class={`text textTitle textNumeral ${styles['score']}`}>
        {`${props.players[0].score} – ${props.players[1].score}`}
      </li>
      <ResultPlayer player={props.players[1]} />
    </ul>
  );
}

export type ResultVerdict = 'won' | 'lost' | 'drawn';

type Position = string | undefined;
type Slot = {
  position: Accessor<Position>;
  setPosition: (position: Position) => void;
};
const CurrentBoard = createContext<Slot | null>(null);
export const ResultAction = createContext<
  ((props: { position: string; verdict: ResultVerdict }) => JSX.Element) | null
>(null);

export function ResultScope(props: { children: JSX.Element }) {
  const [position, setPosition] = createSignal<string>();
  return (
    <CurrentBoard value={{ position, setPosition }}>
      {props.children}
    </CurrentBoard>
  );
}

export function FinalPosition(props: { value: Position }) {
  const board = useContext(CurrentBoard);
  if (!board) return null;
  createSteadyEffect(
    () => props.value,
    (value) => {
      board.setPosition(value);
      return () => board.setPosition(undefined);
    }
  );
  return null;
}

export function ShareAction(props: { verdict: ResultVerdict | 'neutral' }) {
  const board = useContext(CurrentBoard);
  const Action = useContext(ResultAction);
  const result = () => {
    const position = board?.position();
    const verdict = props.verdict;
    return Action && position && verdict !== 'neutral'
      ? { Action, position, verdict }
      : null;
  };
  return (
    <Show when={result()} keyed>
      {(data) => (
        <data.Action position={data.position} verdict={data.verdict} />
      )}
    </Show>
  );
}
