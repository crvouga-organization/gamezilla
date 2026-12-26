import { useLingui } from '@platform/lingui-solid-client/macro';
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
      <Show when={nav.playing()} fallback={props.setup()}>
        {props.play()}
      </Show>
    </>
  );
}

export const PUZZLE_MODES = {
  practice: ['puzzle-packs', 'puzzle-feed'],
  challenges: ['sprint', 'survival'],
} as const;

export type PuzzlePracticeMode = (typeof PUZZLE_MODES.practice)[number];
export type PuzzleChallengeMode = (typeof PUZZLE_MODES.challenges)[number];
export type PuzzleMode = PuzzlePracticeMode | PuzzleChallengeMode;

export function usePuzzleModeLabel(): (mode: PuzzleMode) => string {
  const { t } = useLingui();
  return (mode) => {
    switch (mode) {
      case 'puzzle-packs':
        return t`Puzzle Packs`;
      case 'puzzle-feed':
        return t`Puzzle Feed`;
      case 'sprint':
        return t`Puzzle Sprint`;
      case 'survival':
        return t`Puzzle Survival`;
    }
  };
}
