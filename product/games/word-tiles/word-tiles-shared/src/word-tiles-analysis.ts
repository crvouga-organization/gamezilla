import {
  type ActorDefinition,
  type ActorRef,
  openActor,
} from '@platform/actor-shared/actor';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { analyze } from './word-tiles-analysis-worker';
import type { WordTilesChoices } from './word-tiles-bot';
import type { ExchangePlan, RackBenchmark } from './word-tiles-equity';
import type { WordLookup } from './word-tiles-lexicon-codec';
import type { GeneratedMove } from './word-tiles-moves';
import type { rackComparison } from './word-tiles-rack-review';

type Request =
  | { kind: 'bot'; position: string; hand: string; difficulty: BotDifficulty }
  | { kind: 'prepare'; key: string }
  | { kind: 'hint' | 'benchmark'; position: string; hand: string }
  | {
      kind: 'review';
      position: string;
      action: string;
      quick: boolean;
      rack: string | null;
    };

export type TurnAnalysis = {
  best: GeneratedMove | null;
  comparison: ReturnType<typeof rackComparison>;
};
type Result =
  | { kind: 'bot'; choices: WordTilesChoices }
  | { kind: 'prepare'; lookup: WordLookup | null }
  | { kind: 'hint'; move: GeneratedMove | null; exchange: ExchangePlan | null }
  | { kind: 'benchmark'; benchmark: RackBenchmark }
  | { kind: 'review'; analysis: TurnAnalysis };

function review(data: Record<string, unknown>) {
  const rack = data['rack'];
  return (
    typeof data['action'] === 'string' &&
    typeof data['quick'] === 'boolean' &&
    (rack === null || (typeof rack === 'string' && /^[A-Z?]{0,7}$/.test(rack)))
  );
}
function botHand(data: Record<string, unknown>) {
  return (
    typeof data['hand'] === 'string' &&
    (data['difficulty'] === 'easy' ||
      data['difficulty'] === 'medium' ||
      data['difficulty'] === 'hard')
  );
}
function input(data: unknown): data is Request {
  if (!record(data)) return false;
  const kind = data['kind'];
  if (kind === 'prepare') return typeof data['key'] === 'string';
  if (typeof data['position'] !== 'string') return false;
  if (kind === 'bot') return botHand(data);
  if (kind === 'review') return review(data);
  return (
    (kind === 'hint' || kind === 'benchmark') &&
    typeof data['hand'] === 'string'
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function move(value: unknown) {
  return (
    record(value) &&
    Number.isFinite(value['score']) &&
    Array.isArray(value['placed']) &&
    Array.isArray(value['tiles']) &&
    value['tiles'].length === value['placed'].length &&
    value['tiles'].length <= 7 &&
    value['tiles'].every(
      (tile: unknown) =>
        record(tile) &&
        Number.isInteger(tile['cell']) &&
        Number.isInteger(tile['tile']) &&
        (tile['assigned'] === null || typeof tile['assigned'] === 'string')
    ) &&
    value['placed'].every(
      (tile: unknown) =>
        record(tile) &&
        Number.isInteger(tile['cell']) &&
        typeof tile['letter'] === 'string' &&
        typeof tile['blank'] === 'boolean'
    )
  );
}
function comparison(value: unknown) {
  return (
    value === null ||
    (record(value) &&
      move(value['best']) &&
      (value['bingo'] === null || move(value['bingo'])) &&
      typeof value['complete'] === 'boolean' &&
      Number.isFinite(value['delta']))
  );
}
function exchange(value: unknown) {
  return (
    value === null ||
    (record(value) &&
      Number.isFinite(value['equity']) &&
      Array.isArray(value['keep']) &&
      value['keep'].every(Number.isInteger) &&
      Array.isArray(value['discard']) &&
      value['discard'].every(Number.isInteger))
  );
}
function lookup(value: unknown) {
  return (
    value === null ||
    (record(value) &&
      typeof value['artifact'] === 'string' &&
      Array.isArray(value['blocks']) &&
      value['blocks'].every(
        (block: unknown) =>
          record(block) &&
          typeof block['word'] === 'string' &&
          Number.isInteger(block['end'])
      ))
  );
}
function benchmark(value: unknown) {
  return (
    record(value) &&
    Number.isFinite(value['bestScore']) &&
    typeof value['hasSevenTilePlay'] === 'boolean' &&
    (value['bestMove'] === null || move(value['bestMove']))
  );
}
function analysis(value: unknown) {
  return (
    record(value) &&
    (value['best'] === null || move(value['best'])) &&
    comparison(value['comparison'])
  );
}
function validChoices(choices: unknown) {
  return (
    choices === null ||
    typeof choices === 'string' ||
    (Array.isArray(choices) &&
      choices.length > 0 &&
      choices.every((choice: unknown) => typeof choice === 'string'))
  );
}
function output(data: unknown): data is Result {
  if (!record(data)) return false;
  switch (data['kind']) {
    case 'bot':
      return validChoices(data['choices']);
    case 'prepare':
      return lookup(data['lookup']);
    case 'hint':
      return (
        (data['move'] === null || move(data['move'])) &&
        exchange(data['exchange'])
      );
    case 'benchmark':
      return benchmark(data['benchmark']);
    case 'review':
      return analysis(data['analysis']);
    default:
      return false;
  }
}

export const wordTilesDefinition: ActorDefinition<Request, Result> = {
  name: 'word-tiles',
  input,
  output,
  create:
    () =>
    async (request, { signal }) => {
      signal.throwIfAborted();
      return analyze(request, signal);
    },
};

const runtime: { actor?: ActorRef<Request, Result> } = {};
export function wordTilesActor() {
  runtime.actor ??= openActor(wordTilesDefinition);
  return runtime.actor;
}
export type { Request, Result };
