import styles from '@pkgs/game-ui-client-ts/game-menu-screen/game-menu-screen.module.css';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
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
import { For, Show } from 'solid-js';
import { GameChoiceGrid } from '../game-choice-grid';
import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
  GameSetupDetails,
} from '../game-lobby/index';
import { GameTile, gameMotif } from '../game-tile/index';

const destinations = {
  puzzles: 'puzzle',
  statistics: 'stats',
  study: 'theme',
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
  /** Destinations in display order, all with equal visual emphasis. */
  choices: readonly GameMenuChoice[];
  /** The `key` of the choice on its way open, marked busy until it shows. */
  opening?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function ChoiceTile(props: {
  choice: GameMenuChoice;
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
        cue('forward');
        confirmNavigation(props.choice.onClick);
      }}
      {...dataAttrs({ component: 'GameMenuChoice', ...props.choice.dataSet })}
    >
      <Subject
        subject={destinations[props.choice.destination]}
        use="destination"
      />
      <span class={`${styles['words']} text textHeading`}>
        {props.choice.title}
      </span>
      <span class={styles['chevron']} aria-hidden="true">
        <ChevronRightIcon size="md" />
      </span>
    </SdkButton>
  );
}

/** A centered game identity followed by every destination in the game's order. */
export function GameMenuScreen(props: GameMenuScreenProps): JSX.Element {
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
        </div>
      </header>
      <ul class={styles['grid']}>
        <For each={props.choices}>
          {(choice) => (
            <li class={styles['item']}>
              <ChoiceTile
                choice={choice}
                opening={props.opening === choice.key}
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
  props: PreparationRequest & { next?: JSX.Element; children: JSX.Element }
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
      task: 'start' | 'search';
      progress: JSX.Element;
    }
  | { task: 'opening' | 'return' | 'stop-search' | 'practice' };
/** Explain one requirement in the preparation sequence. */
export function PreparationStep(
  props: Step & { children: JSX.Element }
): JSX.Element {
  return (
    <GameLobbyDock
      status={'progress' in props ? props.progress : undefined}
      statusLines={2}
    >
      {props.children}
    </GameLobbyDock>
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

export function TimeControlChoice(props: {
  value: string;
  onChange: (value: string) => void;
  presets: readonly { key: string; minutes: number; increment: number }[];
}): JSX.Element {
  return (
    <GameChoiceGrid
      label={<Trans>Time control</Trans>}
      value={props.value}
      onChange={props.onChange}
      choices={props.presets.map(({ key, minutes, increment }) => ({
        value: key,
        title: minutes === 0 ? <Trans>Untimed</Trans> : key,
        detail:
          minutes === 0 ? (
            <Trans>No clock</Trans>
          ) : increment ? (
            <Trans>
              {minutes} min + {increment} sec
            </Trans>
          ) : (
            <Trans>{minutes} min</Trans>
          ),
        dataSet: { testid: 'game-clock-' + key },
      }))}
    />
  );
}
