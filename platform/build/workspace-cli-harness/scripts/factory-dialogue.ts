import { isObjectValue, parseChecked } from './checked-shape';
import type { Message } from './factory-inference';

const HISTORY = 70_000;
const DROPPED = 'Dropped to save room. Ask again if you need it.';

export class Mistake extends Error {}

export function plain(text: unknown): string {
  return String(text)
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/#{2,}|:{2,}/g, ' ')
    .replace(/ {2,}/g, ' ')
    .slice(0, 200);
}

export function parseAnswer(answer: string): Readonly<Record<string, unknown>> {
  if (!answer.trim())
    throw new Mistake('Your answer was empty. Think less and send one action.');
  const text = answer.slice(answer.lastIndexOf('</think>') + 1);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start)
    throw new Mistake('Reply with one JSON object and nothing else.');
  try {
    return parseChecked(
      isObjectValue,
      text.slice(start, end + 1),
      'Factory answer'
    );
  } catch {
    throw new Mistake(
      'That is not one valid JSON object. Escape quotes and newlines inside strings, and shorten long edits.'
    );
  }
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
