import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { Device } from '@product/command-contents-harness/people';
import { NOBODY } from '@product/command-contents-harness/people';
import type { Answer } from '@product/command-contents-harness/phones';
import type * as z from 'zod';
import { fieldsOf } from './commands';
import { headersOf, ORIGIN, post } from './requests';
import type { Stage } from './stage';

export type Visitor = {
  readonly stage: Stage;
  readonly device: Device;
  readonly token: string | null;
  readonly ask: (request: Request) => Promise<Answer>;
};

export type Finding = {
  readonly status: string;
  readonly content: string | null;
  readonly response?: unknown;
  readonly wrong?: string;
};

type Question = { readonly question: string; readonly params: JsonValue };

export type Door = {
  readonly schema: z.ZodType;
  readonly isPersonal: boolean;
  readonly mayNoteIn?: readonly string[];
  readonly knock: (visitor: Visitor, params: unknown) => Promise<Finding>;
  readonly expects?: (params: unknown) => string;
  readonly sameAs?: (params: unknown) => Question;
};

const OPENED: ReadonlySet<number> = new Set([101, 200, 204]);
const TURNED_AWAY: ReadonlySet<number> = new Set([403, 404, 422]);
const NOT_KNOWN = 401;

export const isOpened = ({ status }: Answer): boolean => OPENED.has(status);

function statusFor({ device }: Visitor, answer: Answer): string {
  const { status } = answer;
  if (isOpened(answer)) return 'ok';
  const isStranger = status === NOT_KNOWN && device.name === NOBODY;
  return TURNED_AWAY.has(status) || isStranger
    ? 'denied'
    : `HTTP ${String(status)}`;
}

export function findingOf(
  visitor: Visitor,
  answer: Answer,
  shown = answer.text
): Finding {
  const status = statusFor(visitor, answer);
  return { status, content: status === 'ok' ? shown : answer.text };
}

export const named = (value: unknown, name: string): string =>
  String(fieldsOf(value)[name]);

const senderOf = ({ device: { id }, token }: Visitor) => ({ id, token });

export const reads = (visitor: Visitor, path: string): Promise<Answer> =>
  visitor.ask(
    new Request(new URL(path, ORIGIN), {
      headers: headersOf(senderOf(visitor)),
    })
  );

export const posts = (
  visitor: Visitor,
  path: string,
  body: unknown
): Promise<Answer> =>
  visitor.ask(post(path, senderOf(visitor), assertJsonValue(body)));
