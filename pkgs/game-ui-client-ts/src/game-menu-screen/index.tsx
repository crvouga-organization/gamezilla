import styles from '@pkgs/game-ui-client-ts/game-menu-screen/game-menu-screen.module.css';
import { ChevronRightIcon, SettingsIcon } from '@pkgs/ui-root-client-ts/icons';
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
import { GameLobbyScreen } from '../game-lobby';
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
  settings?: { label: string; testid: string; open: () => void } | undefined;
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
  dataSet?: ComponentDataSet | undefined;
};

function ChoiceTile(props: { choice: GameMenuChoice }): JSX.Element {
  const confirmNavigation = useConfirmNavigation();
  const cue = useUiCue();

  return (
    <>
      <SdkButton
        type="button"
        class={`${styles['tile']} clickable clickableTint`}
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
      <Show when={props.choice.settings}>
        {(settings) => (
          <SdkButton
            type="button"
            class={`${styles['tile']} ${styles['settings']} clickable clickableTint`}
            aria-label={settings().label}
            title={settings().label}
            data-testid={settings().testid}
            onClick={() => confirmNavigation(settings().open)}
          >
            <SettingsIcon size="lg" />
          </SdkButton>
        )}
      </Show>
    </>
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
        <div>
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
              <ChoiceTile choice={choice} />
            </li>
          )}
        </For>
      </ul>
    </GameLobbyScreen>
  );
}

export {
  Preparation,
  PreparationStep,
  PuzzleThemes,
  SearchGuide,
} from '../preparation';
