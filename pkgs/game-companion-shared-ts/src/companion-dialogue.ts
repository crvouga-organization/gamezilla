import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  createHistory,
  type DialogueHistory,
  type DialogueQuery,
  type ResponseRule,
  recordResponse,
  selectResponse,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import {
  companionRecordings,
  companionScript,
  type ResponseGroup,
} from '@pkgs/tts-root-shared-ts/companion-script';
import { normalizeTextForTts } from '@pkgs/tts-root-shared-ts/normalize-text-for-tts';
import { responseRules } from './response-rules';

type Rule = ResponseRule<ResponseGroup>;

const KNOWN_RECORDINGS: ReadonlySet<string> = new Set(companionRecordings());

export type DialogueDecision =
  | {
      readonly text: string;
      readonly response: ResponseGroup;
      readonly reason: null;
      readonly pending?: false | undefined;
    }
  | {
      readonly text: null;
      readonly response: ResponseGroup | null;
      readonly reason: string | null;
      readonly pending?: boolean | undefined;
    };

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

function pickRecordedLine(
  startIndex: number,
  lines: readonly string[],
  ready: (line: string) => boolean
): { readonly text: string; readonly next: number } | null {
  if (lines.length === 0) return null;
  for (let i = 0; i < lines.length; i++) {
    const index = (startIndex + i) % lines.length;
    const text = lines[index];
    if (text && ready(normalizeTextForTts(text)))
      return { text, next: index + 1 };
  }
  return null;
}

function matchPreferredRule(args: {
  readonly query: DialogueQuery;
  readonly candidates: readonly Rule[];
  readonly preferredText: string;
  readonly exactOnly: boolean | undefined;
  readonly now: number;
  readonly ready: (line: string) => boolean;
  readonly history: DialogueHistory<ResponseGroup>;
}): {
  readonly decision: DialogueDecision;
  readonly nextHistory: DialogueHistory<ResponseGroup>;
} | null {
  const normalized = normalizeTextForTts(args.preferredText);
  if (!normalized || !args.ready(normalized)) return null;
  if (args.exactOnly !== true && !KNOWN_RECORDINGS.has(normalized)) return null;
  for (const candidate of args.candidates) {
    const { rule, reason } = selectResponse(
      args.query,
      [candidate],
      args.history,
      args.now
    );
    if (reason === 'already used') continue;
    if (!rule) {
      return {
        decision: { text: null, response: null, reason },
        nextHistory: args.history,
      };
    }
    return {
      decision: {
        text: args.preferredText,
        response: rule.response,
        reason: null,
      },
      nextHistory: recordResponse(args.history, rule, args.now),
    };
  }
  return {
    decision: { text: null, response: null, reason: 'already used' },
    nextHistory: args.history,
  };
}

function pickCandidateDecision(args: {
  readonly query: DialogueQuery;
  readonly candidates: readonly Rule[];
  readonly now: number;
  readonly seed: number;
  readonly ready: (line: string) => boolean;
  readonly history: DialogueHistory<ResponseGroup>;
  readonly cursor: Map<ResponseGroup, number>;
}): {
  readonly decision: DialogueDecision;
  readonly nextHistory: DialogueHistory<ResponseGroup>;
} {
  for (const candidate of args.candidates) {
    const lines = companionScript[candidate.response];
    assert.positiveInteger(
      lines.length,
      'companion script group must have at least one line'
    );
    const start =
      args.cursor.get(candidate.response) ?? args.seed % lines.length;
    const line = pickRecordedLine(start, lines, args.ready);
    if (!line) continue;
    const { rule, reason } = selectResponse(
      args.query,
      [candidate],
      args.history,
      args.now
    );
    if (reason === 'already used') continue;
    if (!rule) {
      return {
        decision: { text: null, response: null, reason },
        nextHistory: args.history,
      };
    }
    args.cursor.set(rule.response, line.next);
    return {
      decision: { text: line.text, response: rule.response, reason: null },
      nextHistory: recordResponse(args.history, rule, args.now),
    };
  }
  return {
    decision: {
      text: null,
      response: args.candidates[0]?.response ?? null,
      reason: 'recording pending',
      pending: true,
    },
    nextHistory: args.history,
  };
}

export function createCompanionDialogue(
  ready: (line: string) => boolean = (line) => KNOWN_RECORDINGS.has(line)
) {
  let history = empty;
  let seed: number | undefined;
  const cursor = new Map<ResponseGroup, number>();

  return (
    query: DialogueQuery,
    now: number,
    preferredText?: string,
    exactOnly?: boolean
  ): DialogueDecision => {
    seed ??= Math.floor(now / SEED_STEP_MS);
    const candidates = ranked(query, now);
    if (candidates.length === 0)
      return { text: null, response: null, reason: 'no matching rule' };

    const trimmed = preferredText?.trim();
    if (trimmed) {
      const exact = matchPreferredRule({
        query,
        candidates,
        preferredText: trimmed,
        exactOnly,
        now,
        ready,
        history,
      });
      if (exact !== null) {
        history = exact.nextHistory;
        return exact.decision;
      }
      if (exactOnly)
        return { text: null, response: null, reason: 'exact text unrecorded' };
    }

    const picked = pickCandidateDecision({
      query,
      candidates,
      now,
      seed,
      ready,
      history,
      cursor,
    });
    history = picked.nextHistory;
    return picked.decision;
  };
}
