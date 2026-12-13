import {
  frameActionItems,
  useDeviceBoardProps,
} from '@libs/game-session-client-ts/game-frame-play';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import type { GameFrameBoardProps } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  dynamicComponent,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';

/**
 * The matched game's board, tools and optional controls share one session.
 * The board's own words about live play (a round, who rides) go to
 * `onLine`, for the stage's one status line: nothing is written around the
 * board that could move it.
 */
export function MultiplayerFrameBoard(props: {
  game: GamePresentation<JSX.Element>;
  board: GameFrameBoardProps;
  onLine?: ((line: string | null) => void) | undefined;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const frame = createMemo(() => props.game.frame);
  const session = createMemo(() => {
    const current = frame();
    return untrack(() =>
      current.createBoard(
        useDeviceBoardProps(
          props.board,
          () => !!device?.readOnly && props.game.canFlip
        )
      )
    );
  });
  const actions = createMemo(() =>
    frameActionItems(session().actions(), props.board.testId)
  );
  const line = createMemo(() => session().line?.() ?? null);
  const tell = (value: string | null): void => {
    untrack(() => props.onLine)?.(value);
  };
  createEffect(line, tell);
  onCleanup(() => tell(null));
  const Board = dynamicComponent(() => session().Board);
  const Controls = dynamicComponent(() => session().controls);
  return (
    <Section purpose="play">
      <Board />
      <Show when={!device?.readOnly}>
        <TurnActions scope="board" operations={actions().boardActions} />
        <TurnActions scope="board" operations={actions().sessionActions} />
        <Show when={session().controls}>
          <Controls />
        </Show>
      </Show>
    </Section>
  );
}
