import styles from '@pkgs/game-ui-client-ts/game-menu-screen/game-menu-screen.module.css';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ChevronRightIcon } from '@pkgs/ui-root-client-ts/icons';
import type { MainMenuItem } from '@pkgs/ui-root-client-ts/main-menu-item-row';
import { useConfirmNavigation } from '@pkgs/ui-root-client-ts/pending-navigation';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import {
  type StateSubject,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { type Accessor, createMemo, For, Show } from 'solid-js';
import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
  GameSetupDetails,
} from '../game-lobby/index';
import { GameTile, gameMotif } from '../game-tile/index';

export { GameLobbySetupBoard } from '../game-lobby/index';

const destinations = {
  puzzles: 'puzzle',
  statistics: 'stats',
  study: 'theme',
  tournaments: 'tournaments',
  history: 'history',
  sharedPlay: 'friends',
  practiceBot: 'automation',
  matchmaking: 'matchmaking',
  settings: 'settings',
  instructions: 'rules',
  play: 'games',
  findPlayers: 'search',
  buildPuzzle: 'theme',
} as const satisfies Record<string, StateSubject>;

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
  /** How many people one game seats, said after the subtitle; left out for a game played alone. */
  players?: number | undefined;
  /**
   * Destinations in display order, all with equal visual emphasis. A
   * choice's `status` says what is happening behind it right now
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
          <Subject subject={destinations[destination()]} use="destination" />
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
      <header class={styles['hero']} data-layout="hero">
        <span class={styles['art']}>
          <GameTile motif={gameMotif(props.gameId)} size="cover" />
        </span>
        <div class={styles['heroWords']}>
          <h1 class="text textTitle min-w-0 break-words">{props.title}</h1>
          <Show when={props.subtitle}>
            <p class="text textCaption">{props.subtitle}</p>
          </Show>
          <Show when={(props.players ?? 0) > 1 && props.players}>
            {(players) => (
              <p class="text textCaption" data-fact="players">
                <Plural value={players()} one="# player" other="# players" />
              </p>
            )}
          </Show>
        </div>
      </header>
      <ul class={styles['grid']}>
        <For each={choiceKeys()}>
          {(key) => (
            <li class={styles['item']}>
              <ChoiceTile
                choice={() => choiceByKey().get(key)}
                opening={props.opening === key}
              />
            </li>
          )}
        </For>
      </ul>
    </GameLobbyScreen>
  );
}

export function PuzzleThemes(props: {
  selected: number;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameSetupDetails
      testId="puzzle-theme-settings"
      title={<Trans>Themes</Trans>}
      value={
        <Show when={props.selected > 0} fallback={<Trans>Any theme</Trans>}>
          <Trans>{props.selected} chosen</Trans>
        </Show>
      }
    >
      {props.children}
    </GameSetupDetails>
  );
}
type PreparationRequest =
  | { activity: 'puzzle' }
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
      status={'progress' in props ? props.progress : undefined}
      reserveStart={
        props.task === 'opening' ||
        (props.task === 'start' && props.reserveStart)
      }
      statusLines={props.task === 'opening' ? 2 : undefined}
    >
      {props.children}
    </GameLobbyDock>
  );
}

/** Leave room for the seat badges to wrap as a live player name arrives. */
export function SetupSeatIdentity(props: {
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class="flex flex-wrap items-center content-start gap-ui-sm holdsLines2">
      {props.children}
    </div>
  );
}

export function SearchGuide(props: { children: JSX.Element }): JSX.Element {
  return (
    <GameSetupDetails
      testId="multiplayer-guide"
      title={<Trans>How it works</Trans>}
    >
      {props.children}
    </GameSetupDetails>
  );
}
