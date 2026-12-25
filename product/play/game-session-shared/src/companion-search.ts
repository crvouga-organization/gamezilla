import {
  type ActorDefinition,
  type ActorRef,
  actorEntry,
  openActor,
} from '@platform/actor-shared/actor';
import type {
  CompanionSuggestion,
  CompanionTasks,
  MoveVerdict,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';

type Mode = 'quick' | 'standard' | 'finished' | 'hint';
type Strength = 'medium' | 'hard';
type Search =
  | { kind: 'evaluate'; position: string; mode: Mode }
  | { kind: 'reply'; position: string; strength: Strength };
type Result<T> =
  | { kind: 'evaluation'; value: T }
  | { kind: 'reply'; action: string | null | readonly string[] };
type Engine<T> = {
  name: string;
  valid: (value: unknown) => value is T;
  evaluate: (position: string, mode: Mode) => T;
  reply?: (
    position: string,
    strength: Strength
  ) => string | null | readonly string[];
  pick?: (choices: readonly string[], random: () => number) => string | null;
};
type Format<T> = {
  mode?: (request: ReviewRequest) => Mode;
  verdict: (move: RecordedMove, ply: number, value: T) => MoveVerdict | null;
  hint: (position: string, value: T) => CompanionSuggestion | null;
};

function input(value: unknown): value is Search {
  if (
    !value ||
    typeof value !== 'object' ||
    !('position' in value) ||
    typeof value.position !== 'string' ||
    !('kind' in value)
  )
    return false;
  if (value.kind === 'evaluate')
    return (
      'mode' in value &&
      (value.mode === 'quick' ||
        value.mode === 'standard' ||
        value.mode === 'finished' ||
        value.mode === 'hint')
    );
  return (
    value.kind === 'reply' &&
    'strength' in value &&
    (value.strength === 'medium' || value.strength === 'hard')
  );
}

function definition<T>(engine: Engine<T>): ActorDefinition<Search, Result<T>> {
  return {
    name: engine.name,
    input,
    output(value): value is Result<T> {
      if (!value || typeof value !== 'object' || !('kind' in value))
        return false;
      if (value.kind === 'evaluation')
        return 'value' in value && engine.valid(value.value);
      return (
        value.kind === 'reply' &&
        'action' in value &&
        (value.action === null ||
          typeof value.action === 'string' ||
          (Array.isArray(value.action) &&
            value.action.every(
              (action: unknown) => typeof action === 'string'
            )))
      );
    },
    create: () => (request) =>
      request.kind === 'evaluate'
        ? {
            kind: 'evaluation',
            value: engine.evaluate(request.position, request.mode),
          }
        : {
            kind: 'reply',
            action: engine.reply?.(request.position, request.strength) ?? null,
          },
  };
}

// A task owns its worker. Closing it also interrupts synchronous searches.
// Request one position at a time so cancellation cannot queue a whole game.
function run<T, R>(
  actor: ActorDefinition<Search, Result<T>>,
  work: (ref: ActorRef<Search, Result<T>>, active: () => boolean) => Promise<R>,
  done: (value: R) => void,
  failure: R
) {
  let ref: ActorRef<Search, Result<T>>;
  try {
    ref = openActor(actor);
    if (!ref.remote) {
      ref.stop();
      return null;
    }
  } catch {
    return null;
  }
  let active = true;
  const stop = () => {
    active = false;
    ref.stop();
  };
  const finish = (value: R) => {
    if (!active) return;
    stop();
    done(value);
  };
  void work(ref, () => active).then(finish, () => finish(failure));
  return stop;
}

function reviewPositions<T>(
  request: ReviewRequest,
  format: Format<T>,
  emit: (verdict: MoveVerdict) => void
) {
  return async (ref: ActorRef<Search, Result<T>>, active: () => boolean) => {
    const mode = format.mode?.(request) ?? 'standard';
    for (let i = request.from ?? 0; i < request.moves.length; i++) {
      const move = request.moves[i];
      if (!move) return false;
      const result = await ref.ask({
        kind: 'evaluate',
        position: move.before,
        mode,
      });
      if (!active() || result.kind !== 'evaluation') return false;
      const verdict = format.verdict(move, i + 1, result.value);
      if (!verdict) return false;
      emit(verdict);
      if (!active()) return false;
    }
    return true;
  };
}

export function companionSearch<T>(engine: Engine<T>) {
  const actor = definition(engine);
  function tasks(format: Format<T>): CompanionTasks {
    return {
      review(request, emit, done) {
        return run(actor, reviewPositions(request, format, emit), done, false);
      },
      suggest(position, done) {
        return run(
          actor,
          async (ref, active) => {
            const result = await ref.ask({
              kind: 'evaluate',
              position,
              mode: 'hint',
            });
            return active() && result.kind === 'evaluation'
              ? format.hint(position, result.value)
              : null;
          },
          done,
          null
        );
      },
      reply(position, strength, random, done) {
        if (!engine.reply || strength === 'easy') return null;
        return run(
          actor,
          async (ref, active) => {
            const result = await ref.ask({ kind: 'reply', position, strength });
            if (!active() || result.kind !== 'reply') return null;
            const { action } = result;
            return action === null || typeof action === 'string'
              ? action
              : (engine.pick?.(action, random) ?? null);
          },
          done,
          null
        );
      },
    };
  }
  return { entry: actorEntry(actor), tasks };
}
