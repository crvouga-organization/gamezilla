import type { Message } from '@platform/factory-shared/agent-ports';

const HISTORY = 70_000;
const DROPPED = 'Dropped to save room. Ask again if you need it.';

export class Mistake extends Error {}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAnswer(answer: string): Readonly<Record<string, unknown>> {
  if (!answer.trim())
    throw new Mistake('Your answer was empty. Think less and send one action.');
  const text = answer.slice(answer.lastIndexOf('</think>') + 1);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start)
    throw new Mistake('Reply with one JSON object and nothing else.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Mistake(
      'That is not one valid JSON object. Escape quotes and newlines inside strings, and shorten long edits.'
    );
  }
  if (!isRecord(parsed))
    throw new Mistake('Reply with one JSON object and nothing else.');
  return parsed;
}

export function recent(
  messages: readonly Message[],
  budget = HISTORY
): readonly Message[] {
  const opening = messages.slice(0, 2);
  let left = opening.reduce((sum, { content }) => sum - content.length, budget);
  const rest = messages
    .slice(2)
    .toReversed()
    .map((message, age) => {
      left -= message.content.length;
      if (left >= 0 || age === 0) return message;
      const content =
        message.role === 'user' ? DROPPED : message.content.slice(0, 200);
      return { ...message, content };
    });
  return [...opening, ...rest.toReversed()];
}
