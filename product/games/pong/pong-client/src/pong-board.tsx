import { createSteadyRenderEffect } from '@platform/clock-client/steady';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { JSX } from '@solidjs/web';
import { onCleanup, untrack } from 'solid-js';
import { PongBoardView, type PongBoardViewProps } from './pong-board-view';

/** The court, releasing its controls when it closes. */
export function PongBoard(props: PongBoardViewProps): JSX.Element {
  usePongInputRelease(() => props.simulation);
  return (
    <PongBoardView
      onBrowse={props.onBrowse}
      simulation={props.simulation}
      position={props.position}
      finalPosition={props.finalPosition}
      replay={props.replay}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      setup={props.setup}
      hand={props.hand}
      committed={props.committed}
      commitment={props.commitment}
      drawToAnswer={props.drawToAnswer}
      arrival={props.arrival}
      suggested={props.suggested}
      seats={props.seats}
    />
  );
}

function usePongInputRelease(
  current: () => GameSimulationControls | undefined
): void {
  let controls: GameSimulationControls | undefined;
  createSteadyRenderEffect(current, (value) => {
    controls = value;
  });
  onCleanup(() =>
    untrack(() => {
      for (const side of controls?.sides ?? [])
        controls?.onInput(side, { kind: 'direction', direction: 0 });
      controls?.onRelease();
    })
  );
}
