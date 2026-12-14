import {
  createHistory,
  type DialogueQuery,
  recordResponse,
  selectResponse,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import {
  coachScript,
  type ResponseGroup,
} from '@pkgs/tts-root-shared-ts/coach-script';
import { responseRules } from './response-rules';

const empty = createHistory<ResponseGroup>();

export function createCoachDialogue(
  ready: (line: string) => boolean = () => true
) {
  let history = empty;
  const cursor = new Map<ResponseGroup, number>();
  return (query: DialogueQuery, now: number) => {
    const best = selectResponse(query, responseRules, empty, now);
    if (!best.rule) return { text: null, response: null, reason: best.reason };
    const { rule, reason } = selectResponse(query, [best.rule], history, now);
    if (!rule) return { text: null, response: null, reason };
    const { response } = rule;
    const lines = coachScript[response];
    const start = cursor.get(response) ?? 0;
    for (let i = 0; i < lines.length; i++) {
      const index = (start + i) % lines.length;
      const text = lines[index];
      if (!text || !ready(text)) continue;
      cursor.set(response, index + 1);
      history = recordResponse(history, rule, now);
      return { text, response, reason: null };
    }
    return { text: null, response, reason: 'recording pending', pending: true };
  };
}
