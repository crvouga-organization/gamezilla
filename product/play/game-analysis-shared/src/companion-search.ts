import {
  type ActorDefinition,
  type ActorRef,
  actorEntry,
  openRemoteActor,
  prepareActor,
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

function validMode(value: unknown) {
  return (
    value === 'quick' ||
    value === 'standard' ||
    value === 'finished' ||
    value === 'hint'
  );
}

function validAction(value: unknown) {
  return (
    value === null ||
    typeof value === 'string' ||
    (Array.isArray(value) &&
      value.every((item: unknown) => typeof item === 'string'))
  );
}

function input(value: unknown): value is Search {
  if (
    !value ||
    typeof value !== 'object' ||
    !('position' in value) ||
    typeof value.position !== 'string' ||
    !('kind' in value)
  )
    return false;
  return validRequest(value);
}

function validRequest(value: { kind: unknown }) {
  if (value.kind === 'evaluate')
    return 'mode' in value && validMode(value.mode);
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
        value.kind === 'reply' && 'action' in value && validAction(value.action)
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

function run<T, R>(
  actor: ActorDefinition<Search, Result<T>>,
  work: (ref: ActorRef<Search, Result<T>>, active: () => boolean) => Promise<R>,
  done: (value: R) => void,
  failure: R
) {
  const ref = openRemoteActor(actor);
  if (!ref) return null;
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
  const reply: CompanionTasks['reply'] = (position, strength, random, done) => {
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
  };
  function tasks(format: Format<T>): CompanionTasks {
    return {
      prepare: () => prepareActor(actor.name),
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
      reply,
    };
  }
  return { actor, entry: actorEntry(actor), tasks, reply };
}
