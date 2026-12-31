import { assert } from '@platform/assert-shared/singleton';

const FIRST_REFUSAL = 400;
const FIRST_SERVER_TROUBLE = 500;
const BUSY_STATUSES: readonly number[] = [408, 429];
const TOLD_CHARACTERS = 200;

type Fields = Readonly<Record<string, unknown>>;

export type IdentityAnswer =
  | { readonly fields: Fields; readonly problem: null }
  | { readonly fields: null; readonly problem: string };

export class IdentityAnswerError extends Error {
  override readonly name: string = 'IdentityAnswerError';
  readonly status: number;

  constructor(status: number, message: string) {
    assert.integer(status, 'an identity answer must have a whole status');
    assert.string(message, 'an identity answer must say what is wrong');
    super(message);
    this.status = status;
  }
}

function isRefusal(status: number): boolean {
  return (
    status >= FIRST_REFUSAL &&
    status < FIRST_SERVER_TROUBLE &&
    !BUSY_STATUSES.includes(status)
  );
}

export function mayAnswerLater(error: unknown): boolean {
  return error instanceof IdentityAnswerError && !isRefusal(error.status);
}

function isFields(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fieldsIn(text: string): Fields | null {
  try {
    const value: unknown = JSON.parse(text);
    return isFields(value) ? value : null;
  } catch {
    return null;
  }
}

async function textOf(response: Response): Promise<string | null> {
  try {
    return await response.text();
  } catch {
    return null;
  }
}

export async function readIdentityAnswer(
  question: string,
  response: Response
): Promise<IdentityAnswer> {
  const text = await textOf(response);
  const fields = text === null ? null : fieldsIn(text);
  if (response.ok && fields !== null) return { fields, problem: null };
  const told = fields?.['error'];
  if (typeof told === 'string') return { fields: null, problem: told };
  const status = String(response.status);
  return {
    fields: null,
    problem:
      text === null
        ? `${question} got an answer that broke off (status ${status})`
        : `${question} got no usable answer (status ${status}, ${String(text.length)} characters): ${text.slice(0, TOLD_CHARACTERS)}`,
  };
}
