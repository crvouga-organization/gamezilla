import { createSteadyRenderEffect } from '@platform/clock-client/steady';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  untrack,
  useContext,
} from 'solid-js';

export type ConfirmedSimulationFrame = {
  readonly side: GameSide;
  readonly tick: number;
  readonly position: string;
  readonly completed: boolean;
};

type Participant = {
  readonly id: string;
  readonly owner: string;
  readonly side: GameSide;
};

type Checkpoint = {
  readonly id: string;
  readonly fen: string;
  readonly execution?: SimulationExecution | undefined;
};

type Sample = Omit<ConfirmedSimulationFrame, 'side'> & {
  readonly epoch: string;
  readonly id: string;
  readonly owner?: string;
};

type Listener = (sample: Sample | null) => void;
type Observer = (frame: ConfirmedSimulationFrame | null) => void;

export function createConfirmedSimulation(
  participant: Accessor<Participant | null>
) {
  const listeners = new Set<Listener>();
  function emit(sample: Sample | null) {
    for (const listen of listeners) listen(sample);
  }
  return {
    observing: () => listeners.size > 0,
    source: {
      participant,
      watch(listen: Listener) {
        listeners.add(listen);
        return () => {
          listeners.delete(listen);
        };
      },
    },
    accepting(id: string, owner: string) {
      return (message: Parameters<typeof SimulationStateChanged.is>[0]) => {
        if (!listeners.size || !SimulationStateChanged.is(message)) return;
        const { epoch, tick, state, paused } = message.payload;
        emit(
          paused
            ? null
            : { id, owner, epoch, tick, position: state, completed: false }
        );
      };
    },
    checkpoint(game: Checkpoint | null) {
      if (!listeners.size || game?.execution?.phase !== 'completed') return;
      const { epoch, inputGeneration, tick } = game.execution;
      emit({
        id: game.id,
        epoch: `${epoch}:${inputGeneration}`,
        tick,
        position: game.fen,
        completed: true,
      });
    },
    reset: () => emit(null),
  };
}

type Source = ReturnType<typeof createConfirmedSimulation>['source'];

const Context = createContext<Accessor<Source | undefined> | null>(null);

export function ConfirmedSimulationProvider(props: {
  readonly source: Source | undefined;
  readonly children: JSX.Element;
}) {
  return <Context value={() => props.source}>{props.children}</Context>;
}

function sameParticipant(sample: Sample, participant: Participant): boolean {
  return (
    sample.id === participant.id &&
    (sample.owner === undefined || sample.owner === participant.owner)
  );
}

function obsolete(sample: Sample, through: number): boolean {
  return (
    sample.tick < through || (sample.tick === through && !sample.completed)
  );
}

function observeFrames(participant: Participant, observe: Observer) {
  let epoch: string | undefined;
  let through = -1;
  let finished = false;
  let failed = false;
  function notify(frame: ConfirmedSimulationFrame | null) {
    try {
      observe(frame);
    } catch {
      failed = true;
    }
  }
  const reset = () => {
    if (epoch === undefined) return;
    epoch = undefined;
    through = -1;
    finished = false;
    notify(null);
  };
  return (sample: Sample | null) => {
    if (failed) return;
    if (!sample || !sameParticipant(sample, participant)) return reset();
    if (epoch !== sample.epoch) reset();
    if (finished || (sample.completed && !epoch)) return;
    if (obsolete(sample, through)) return;
    epoch = sample.epoch;
    through = sample.tick;
    finished = sample.completed;
    notify({
      side: participant.side,
      tick: through,
      position: sample.position,
      completed: finished,
    });
    if (failed) reset();
  };
}

export function useConfirmedSimulation(observe: Observer): void {
  const from = useContext(Context);
  const session = useSpaceSessionStatus();
  if (!from) return;
  const binding = createMemo(() => {
    if (session?.following || (session?.liveReadOnly ?? session?.readOnly))
      return null;
    const source = from();
    const seat = source?.participant();
    return source && seat?.owner ? { source, ...seat } : null;
  });
  createSteadyRenderEffect(binding, (bound) => {
    if (!bound) return;
    const receive = observeFrames(bound, observe);
    const stop = bound.source.watch((sample) => {
      const now = untrack(binding);
      const current =
        now?.source === bound.source &&
        now.owner === bound.owner &&
        now.id === bound.id &&
        now.side === bound.side;
      receive(current ? sample : null);
    });
    return () => {
      stop();
      receive(null);
    };
  });
}
