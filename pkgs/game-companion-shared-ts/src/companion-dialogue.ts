import {
  createHistory,
  type DialogueQuery,
  type ResponseRule,
  recordResponse,
  selectResponse,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import {
  companionScript,
  type ResponseGroup,
} from '@pkgs/tts-root-shared-ts/companion-script';
import { responseRules } from './response-rules';

type Rule = ResponseRule<ResponseGroup>;

const empty = createHistory<ResponseGroup>();
const SEED_STEP_MS = 1000;

function ranked(query: DialogueQuery, now: number): readonly Rule[] {
  const order: Rule[] = [];
  let left = responseRules;
  for (let round = 0; round < responseRules.length; round++) {
    const { rule } = selectResponse(query, left, empty, now);
    if (!rule) return order;
    order.push(rule);
    left = left.filter((other) => other.response !== rule.response);
  }
  return order;
}

export function createCompanionDialogue(
  ready: (line: string) => boolean = () => true
) {
  let history = empty;
  let seed: number | undefined;
  const cursor = new Map<ResponseGroup, number>();
  const pick = (response: ResponseGroup, lines: readonly string[]) => {
    const start = cursor.get(response) ?? (seed ?? 0) % lines.length;
    for (let i = 0; i < lines.length; i++) {
      const index = (start + i) % lines.length;
      const text = lines[index];
      if (text && ready(text)) return { text, next: index + 1 };
    }
    return null;
  };
  return (query: DialogueQuery, now: number) => {
    seed ??= Math.floor(now / SEED_STEP_MS);
    const candidates = ranked(query, now);
    if (candidates.length === 0)
      return { text: null, response: null, reason: 'no matching rule' };
    for (const candidate of candidates) {
      const line = pick(
        candidate.response,
        companionScript[candidate.response]
      );
      if (!line) continue;
      const { rule, reason } = selectResponse(query, [candidate], history, now);
      if (reason === 'already used') continue;
      if (!rule) return { text: null, response: null, reason };
      cursor.set(rule.response, line.next);
      history = recordResponse(history, rule, now);
      return { text: line.text, response: rule.response, reason: null };
    }
    return {
      text: null,
      response: candidates[0]?.response ?? null,
      reason: 'recording pending',
      pending: true,
    };
  };
}
