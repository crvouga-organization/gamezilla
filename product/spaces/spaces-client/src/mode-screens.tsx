import { useLingui } from '@platform/lingui-solid-client/macro';
import type { PuzzleMode } from '@platform/turn-game-shared/puzzle-modes';
import { Arrival } from '@platform/ui-semantic-client/semantic-arrival';
import { AfterOpening } from '@product/space-ui-client/visit';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PlayNavigation } from './game-stage-back';
import { DefineBackButton, useGameChoicesName } from './spaces-nav-context';

export type ModeScreensProps = {
  readonly navigation: PlayNavigation;
  readonly setup: () => JSX.Element;
  readonly play: () => JSX.Element;
  readonly playBackLabel?: string | undefined;
};

export function ModeScreens(props: ModeScreensProps): JSX.Element {
  const choices = useGameChoicesName();
  const nav = props.navigation;
  return (
    <>
      <DefineBackButton
        onPress={nav.back}
        label={nav.playing() ? props.playBackLabel : choices()}
      />
      <nav.Dialog />
      <AfterOpening>
        <Show
          when={nav.playing()}
          fallback={<Arrival>{props.setup()}</Arrival>}
        >
          {props.play()}
        </Show>
      </AfterOpening>
    </>
  );
}

export function usePuzzleModeLabel(): (mode: PuzzleMode) => string {
  const { t } = useLingui();
  const labels: Readonly<Record<PuzzleMode, () => string>> = {
    'puzzle-packs': () => t`Puzzle Packs`,
    'puzzle-feed': () => t`Puzzle Feed`,
    'daily-puzzles': () => t`Daily Puzzles`,
    sprint: () => t`Puzzle Sprint`,
    survival: () => t`Puzzle Survival`,
  };
  return (mode) => labels[mode]();
}
