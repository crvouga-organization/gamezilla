import { assert } from '@platform/assert-shared/singleton';
import {
  isObjectValue,
  jsonField,
} from '@platform/factory-shared/checked-shape';
import type { Send, TokenStore } from './console-ports';
import { type Overview, readOverview } from './overview';

export class Unauthorized extends Error {
  constructor(message: string) {
    assert.ok(message.length > 0, 'An unauthorized error needs a message.');
    super(message);
    this.name = 'Unauthorized';
  }
}

type ActionReply = {
  readonly message: string | undefined;
};
export type ConsoleApi = {
  readonly overview: () => Promise<Overview>;
  readonly act: (
    action: string,
    input: Readonly<Record<string, unknown>>
  ) => Promise<ActionReply>;
};
export type ConsoleApiOptions = {
  readonly send: Send;
  readonly tokens: Pick<TokenStore, 'read'>;
  readonly base?: string;
};

const textField = (value: unknown, key: string): string | undefined => {
  const field = jsonField(value, key);
  return typeof field === 'string' ? field : undefined;
};

function refusal(status: number, body: unknown): string | undefined {
  const refused = isObjectValue(body) && body['ok'] === false;
  if (status >= 200 && status < 300 && !refused) return undefined;
  return textField(body, 'error') ?? `The console API answered ${status}.`;
}

export function consoleApi(options: ConsoleApiOptions): ConsoleApi {
  const base = options.base ?? '/api';
  const call = async (path: string, input?: unknown): Promise<unknown> => {
    const token = options.tokens.read();
    const reply = await options.send({
      method: input === undefined ? 'GET' : 'POST',
      path: `${base}/${path}`,
      headers: {
        ...(input === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
    if (reply.status === 401)
      throw new Unauthorized(
        textField(reply.body, 'error') ?? 'A console token is required.'
      );
    const refused = refusal(reply.status, reply.body);
    if (refused !== undefined) throw new Error(refused);
    return reply.body;
  };
  return {
    overview: async () => readOverview(await call('overview')),
    act: async (action, input) => ({
      message: textField(await call(action, input), 'message'),
    }),
  };
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
