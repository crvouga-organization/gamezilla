import {
  createHistory,
  type DialogueHistory,
  increment,
  type ResponseRule,
  recordResponse,
  selectResponse,
  variation,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import type {
  CompanionHabits,
  CompanionRemark,
  CompanionWords,
} from '@pkgs/turn-game-shared-ts/game-companion';

export type CompanionMemory = {
  readonly told: Readonly<Record<string, number>>;
  readonly habits: CompanionHabits;
  readonly game: string;
};

export type CompanionConversation = DialogueHistory<CompanionRemark> & {
  readonly critiques: number;
};
export const NEW_MEMORY: CompanionMemory = { told: {}, habits: {}, game: '' };
export const NEW_CONVERSATION: CompanionConversation = {
  ...createHistory<CompanionRemark>(0),
  critiques: 0,
};

function remarkRule(
  remark: CompanionRemark,
  history: CompanionConversation
): ResponseRule<CompanionRemark> {
  const { topic, subject, minimumTurns } = remark;
  const repeatedCritique =
    remark.tone === 'critique' && minimumTurns > 0 && history.critiques >= 2;
  const interval = Math.max(
    minimumTurns,
    repeatedCritique ? 3 : 0,
    history.last?.minimumTurns === 0 ? 1 : 0
  );
  return {
    criteria: { concept: 'commentary' },
    response: remark,
    group: topic,
    priority: -minimumTurns,
    interval,
    ...(remark.once ? { once: JSON.stringify([topic, subject]) } : {}),
  };
}

export function selectRemark(
  remarks: readonly CompanionRemark[],
  history: CompanionConversation,
  turn: number
) {
  const rules = remarks.map((remark) => remarkRule(remark, history));
  return (
    selectResponse({ concept: 'commentary' }, rules, history, turn).rule
      ?.response ?? null
  );
}

export function remarkText(
  remark: CompanionRemark,
  memory: CompanionMemory,
  history: CompanionConversation = NEW_CONVERSATION
) {
  const repeated = (history.counts[remark.topic] ?? 0) > 0;
  const lines = (repeated ? remark.repeatLines : undefined) ?? remark.lines;
  return variation(lines, memory.told[remark.topic] ?? 0) ?? '';
}

export function recordRemark(
  history: CompanionConversation,
  remark: CompanionRemark,
  turn: number
): CompanionConversation {
  return {
    ...recordResponse(history, remarkRule(remark, history), turn),
    critiques: remark.tone === 'critique' ? history.critiques + 1 : 0,
  };
}

const TURNS_PER_WORDING = 6;

export function standingWords(
  remark: CompanionRemark,
  game: string,
  turn: number
): CompanionWords {
  const seed = Array.from(game).reduce(
    (sum, letter) => sum + letter.charCodeAt(0),
    Math.floor(turn / TURNS_PER_WORDING)
  );
  return {
    message: variation(remark.lines, seed) ?? '',
    mood: remark.mood,
  };
}

export function remembering(
  memory: CompanionMemory,
  remark: CompanionRemark
): CompanionMemory {
  return {
    ...memory,
    told: increment(memory.told, remark.topic),
    habits:
      remark.tone === 'critique'
        ? increment(memory.habits, remark.topic)
        : memory.habits,
  };
}

export function startingGame(
  memory: CompanionMemory,
  game: string
): CompanionMemory {
  if (memory.game === game) return memory;
  const habits = Object.entries(memory.habits)
    .map(([topic, count]): [string, number] => [topic, Math.floor(count / 2)])
    .filter(([, count]) => count > 0);
  return { ...memory, habits: Object.fromEntries(habits), game };
}

function isCounts(value: unknown): value is Readonly<Record<string, number>> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((count) => typeof count === 'number')
  );
}

export function isCompanionMemory(value: unknown): value is CompanionMemory {
  return (
    typeof value === 'object' &&
    value !== null &&
    'told' in value &&
    isCounts(value.told) &&
    'habits' in value &&
    isCounts(value.habits) &&
    'game' in value &&
    typeof value.game === 'string'
  );
}
