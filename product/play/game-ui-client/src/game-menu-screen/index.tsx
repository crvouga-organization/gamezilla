import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { ChevronRightIcon } from '@platform/ui-client/icons';
import type { MainMenuItem } from '@platform/ui-client/main-menu-item-row';
import { useConfirmNavigation } from '@platform/ui-client/pending-navigation';
import { useUiCue } from '@platform/ui-client/theme-context';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import {
  type StateSubject,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import styles from '@product/game-ui-client/game-menu-screen/game-menu-screen.module.css';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { type Accessor, createMemo, For, Show } from 'solid-js';
import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
} from '../game-lobby/index';

const destinations = {
  puzzles: { subject: 'puzzle', activity: 'play' },
  statistics: { subject: 'stats', activity: 'support' },
  study: { subject: 'theme', activity: 'support' },
  tournaments: { subject: 'tournaments', activity: 'play' },
  history: { subject: 'history', activity: 'support' },
  sharedPlay: { subject: 'friends', activity: 'play' },
  practiceBot: { subject: 'automation', activity: 'play' },
  matchmaking: { subject: 'matchmaking', activity: 'play' },
  settings: { subject: 'settings', activity: 'support' },
  instructions: { subject: 'rules', activity: 'support' },
  play: { subject: 'games', activity: 'play' },
  findPlayers: { subject: 'search', activity: 'play' },
  buildPuzzle: { subject: 'theme', activity: 'play' },
} as const satisfies Record<
  string,
  { subject: StateSubject; activity: 'play' | 'support' }
>;

export type GameMenuChoice = Pick<
  MainMenuItem,
  'key' | 'title' | 'caption' | 'dataSet'
> & {
  destination: keyof typeof destinations;
  status?: JSX.Element | undefined;
  onClick: () => void;
};

export type GameMenuScreenProps = {
  /** Stable screen identifier rendered as `data-screen`. */
  screenId: string;
  /** The game's name. */
  title: JSX.Element;
  gameId: string;
  /** One line under the name: what the game is. */
  subtitle?: JSX.Element | undefined;
  /** Optional help button beside the game name and player count. */
  help?: JSX.Element;
  /** How many people one game seats, said after the subtitle; left out for a game played alone. */
  players?: number | undefined;
  /**
   * Destinations in display order. Play spans the menu, while supporting
   * activities share a row when space allows.
   * A choice's `status` says what is happening behind it right now
   * ("Searching for an opponent…", "2 of 13 lessons complete") under its
   * title; it is left out while nothing is, never a standing description.
   */
  choices: readonly GameMenuChoice[];
  /** The `key` of the choice on its way open, marked busy until it shows. */
  opening?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function ChoiceTile(props: {
  choice: Accessor<GameMenuChoice | undefined>;
  opening: boolean;
}): JSX.Element {
  const confirmNavigation = useConfirmNavigation();
  const cue = useUiCue();

  return (
    <SdkButton
      type="button"
      class={`${styles['tile']} clickable clickableTint`}
      aria-busy={props.opening ? 'true' : undefined}
      onClick={() => {
        const current = props.choice();
        if (current === undefined) return;
        cue('forward');
        confirmNavigation(current.onClick);
      }}
      {...dataAttrs({
        component: 'GameMenuChoice',
        ...props.choice()?.dataSet,
      })}
    >
      <Show when={props.choice()?.destination}>
        {(destination) => (
          <Subject
            subject={destinations[destination()].subject}
            use="destination"
          />
        )}
      </Show>
      <span class={styles['words']}>
        <span class="text textHeading">{props.choice()?.title}</span>
        <Show when={props.choice()?.status}>
          {(status) => (
            <span class={`${styles['status']} text textCaption`}>
              {status()}
            </span>
          )}
        </Show>
      </span>
      <span class={styles['chevron']} aria-hidden="true">
        <ChevronRightIcon size="md" />
      </span>
    </SdkButton>
  );
}

/** A centered game identity followed by every destination in the game's order. */
export function GameMenuScreen(props: GameMenuScreenProps): JSX.Element {
  const choiceByKey = createMemo(
    () => new Map(props.choices.map((choice) => [choice.key, choice]))
  );
  const choiceKeys = createMemo(
    () => props.choices.map((choice) => choice.key),
    {
      equals: (prev, next) =>
        prev.length === next.length &&
        prev.every((key, index) => key === next[index]),
    }
  );
  return (
    <GameLobbyScreen
      screenId={props.screenId}
      dataSet={{ component: 'GameMenuScreen', ...props.dataSet }}
    >
      <GameModeCard
        gameId={props.gameId}
        title={props.title}
        help={props.help}
        eyebrow={
          <>
            {props.subtitle}
            <Show when={(props.players ?? 0) > 1 && props.players}>
              {(players) => (
                <span data-fact="players">
                  <Plural value={players()} one="# player" other="# players" />
                </span>
              )}
            </Show>
          </>
        }
      />
      <ul class={styles['grid']}>
        <For each={choiceKeys()}>
          {(key) => {
            const choice = () => choiceByKey().get(key);
            return (
              <li
                class={styles['item']}
                data-activity={
                  destinations[choice()?.destination ?? 'play'].activity
                }
              >
                <ChoiceTile choice={choice} opening={props.opening === key} />
              </li>
            );
          }}
        </For>
      </ul>
    </GameLobbyScreen>
  );
}

export function PuzzleThemes(props: {
  selected: number;
  children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="alternatives"
      toggleTestId="puzzle-theme-settings"
      closeTestId="puzzle-theme-settings-close"
      title={t`Themes`}
      summary={
        <Show when={props.selected > 0} fallback={<Trans>Any theme</Trans>}>
          <Trans>{props.selected} chosen</Trans>
        </Show>
      }
    >
      {props.children}
    </Details>
  );
}
export function TournamentSetup(props: {
  gameId: string;
  title: string;
  format: JSX.Element;
  help: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameLobbyScreen screenId="game-history">
      <GameModeCard
        gameId={props.gameId}
        title={props.title}
        eyebrow={props.format}
        help={props.help}
      />
      {props.children}
    </GameLobbyScreen>
  );
}

export function TournamentRoster(props: {
  players: readonly string[];
  limit: number;
  me: string;
  avatar: (id: string) => JSX.Element;
  name: (id: string) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <table
      class={styles['roster']}
      data-testid="tournament-registration"
      aria-label={t`Registered players`}
    >
      <caption>
        <span class={styles['registration']} role="status">
          <span class="text textLabel">
            <Trans>Registration open</Trans>
          </span>
          <span class="text textCaption textNumeral">
            <Trans>
              {props.players.length}/{props.limit} players
            </Trans>
          </span>
        </span>
      </caption>
      <tbody>
        <For each={props.players}>
          {(id, index) => (
            <tr>
              <td class={styles['ordinal']}>
                <span class="text textCaption textNumeral">{index() + 1}</span>
              </td>
              <th scope="row">
                <div class={styles['entrant']}>
                  <span aria-hidden="true" class="flex shrink-0">
                    {props.avatar(id)}
                  </span>
                  <bdi class={styles['entrantName']}>{props.name(id)}</bdi>
                  <Show when={id === props.me}>
                    <span class={styles['self']}>
                      <Status
                        subject="participant"
                        meaning="info"
                        label={<Trans>You</Trans>}
                      />
                    </span>
                  </Show>
                </div>
              </th>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

type PreparationRequest =
  | { activity: 'puzzle'; help?: JSX.Element }
  | { activity: 'table'; id: string }
  | { activity: 'matchmaking'; stage: string };
/** Group the requirements for starting play with the next available action. */
export function Preparation(
  props: PreparationRequest & {
    next?: JSX.Element;
    /** `beside`: a wide host reads `aside`, then `next`, then `exit` in a second column. */
    arrangement?: 'column' | 'beside' | undefined;
    /** What `next` acts on: the game's settings, or who to invite. */
    aside?: JSX.Element | undefined;
    /** The way out (cancel), after and apart from `next`. */
    exit?: JSX.Element | undefined;
    children: JSX.Element;
  }
): JSX.Element {
  return (
    <GameLobbyScreen
      screenId={
        props.activity === 'puzzle'
          ? 'puzzle-setup'
          : props.activity === 'table'
            ? props.id
            : `matchmaking-${props.stage}`
      }
      dataSet={
        props.activity === 'matchmaking'
          ? { testid: 'multiplayer-screen', stage: props.stage }
          : undefined
      }
      dock={props.next}
      columns={props.arrangement === 'beside' ? 'two' : 'one'}
      aside={props.aside}
      exit={props.exit}
    >
      <Show when={props.activity === 'puzzle'}>
        <GameModeCard
          title={<Trans>Puzzles</Trans>}
          help={props.activity === 'puzzle' ? props.help : undefined}
          eyebrow={<Trans>Rated practice</Trans>}
        />
      </Show>
      {props.children}
    </GameLobbyScreen>
  );
}
type Step =
  | {
      task: 'start';
      reserveStart?: boolean | undefined;
      progress: JSX.Element;
    }
  | { task: 'search'; progress: JSX.Element }
  | { task: 'opening' | 'return' | 'stop-search' | 'practice' };
/** Explain one requirement in the preparation sequence. */
export function PreparationStep(
  props: Step & { children: JSX.Element }
): JSX.Element {
  return (
    <GameLobbyDock
      statusLines={props.task === 'start' ? 2 : undefined}
      status={'progress' in props ? props.progress : undefined}
      reserveStart={props.task === 'start' && props.reserveStart}
    >
      {props.children}
    </GameLobbyDock>
  );
}

/** Keep seat tags visible and allow only the name to shrink. */
export function SetupSeatIdentity(props: {
  name: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={styles['seatIdentity']}>
      <span class={styles['seatName']}>{props.name}</span>
      {props.children}
    </div>
  );
}

/** Seat, clock and readiness share the second line below the player's name. */
export function SetupSeatDetails(props: {
  side: JSX.Element;
  label: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={styles['seatDetails']}>
      {props.side}
      <span class={styles['slotLabel']}>{props.label}</span>
      {props.children}
    </div>
  );
}
