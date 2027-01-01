import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import type { JSX } from '@solidjs/web';
import {
  type ConfirmedSimulationFrame,
  ConfirmedSimulationProvider,
  createConfirmedSimulation,
} from './confirmed-simulation';

export function createConfirmedSimulationFixture(side: GameSide) {
  const id = 'example';
  const owner = 'participant';
  const stream = createConfirmedSimulation(() => ({ id, owner, side }));
  const accept = stream.accepting(id, owner);
  return {
    observing: stream.observing,
    Provider(props: { readonly children: JSX.Element }) {
      return (
        <ConfirmedSimulationProvider source={stream.source}>
          {props.children}
        </ConfirmedSimulationProvider>
      );
    },
    send(frame: ConfirmedSimulationFrame | null) {
      if (!frame || frame.side !== side) return stream.reset();
      const { tick, position, completed } = frame;
      if (!completed) {
        accept(
          SimulationStateChanged({
            version: 1,
            epoch: `${id}:0`,
            tick,
            revision: tick + 1,
            state: position,
            paused: false,
            acknowledged: {},
          })
        );
        return;
      }
      stream.checkpoint({
        id,
        fen: position,
        execution: {
          epoch: id,
          generation: 0,
          inputGeneration: 0,
          tick,
          acknowledged: {},
          phase: 'completed',
          started: true,
          missing: [],
          expiresAt: null,
        },
      });
    },
  };
}
