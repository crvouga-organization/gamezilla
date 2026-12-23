import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';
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
  const nav = untrack(() => props.navigation);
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
