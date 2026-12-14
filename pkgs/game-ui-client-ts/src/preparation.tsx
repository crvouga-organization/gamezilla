import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
  GameSetupDetails,
} from './game-lobby/index';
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
      task: 'placement' | 'opening' | 'start' | 'search';
      progress: JSX.Element;
    }
  | { task: 'return' | 'stop-search' | 'practice' };
/** Explain one requirement in the preparation sequence. */
export function PreparationStep(
  props: Step & { children: JSX.Element }
): JSX.Element {
  return (
    <GameLobbyDock
      status={'progress' in props ? props.progress : undefined}
      statusLines={props.task === 'placement' ? 1 : 2}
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
