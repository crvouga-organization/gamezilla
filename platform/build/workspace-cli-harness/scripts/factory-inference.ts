import { Unavailable } from './factory-availability';
import { InvalidProposal } from './factory-core';

export type Message = Readonly<{
  role: 'system' | 'user' | 'assistant';
  content: string;
}>;
export type Inference = (messages: readonly Message[]) => Promise<string>;

export type InferenceSettings = {
  readonly protocol: string | undefined;
  readonly endpoint: string | undefined;
  readonly model: string | undefined;
  readonly token: string | undefined;
};
export type Transport = (url: URL, init: RequestInit) => Promise<Response>;

const MAX_TOKENS = 8192;
const MAX_ANSWER = 64_000;

function checkStatus({ ok, status }: Response): void {
  if (status === 429) throw new Unavailable('Inference is busy');
  if (status >= 500 || status === 408)
    throw new Unavailable('Inference unavailable');
  if ([400, 413, 422].includes(status))
    throw new InvalidProposal(`Inference refused the request (${status})`);
  if (!ok) throw new Error(`Inference HTTP ${status}`);
}

function parseEndpoint(endpoint: string): URL {
  const url = new URL(endpoint);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Expected an HTTPS inference endpoint without credentials or query parameters'
    );
  return url;
}

function field(value: unknown, key: string | number): unknown {
  return value !== null && typeof value === 'object'
    ? Reflect.get(value, key)
    : undefined;
}

function answerOf(protocol: string, data: unknown): string {
  const message =
    protocol === 'ollama'
      ? field(data, 'message')
      : field(field(field(data, 'choices'), 0), 'message');
  if (message === null || typeof message !== 'object')
    throw new Error('Inference answered in an unknown shape');
  const answer = field(message, 'content') ?? '';
  if (typeof answer !== 'string')
    throw new Error('Inference answered in an unknown shape');
  return answer.slice(0, MAX_ANSWER);
}

export function inference(
  settings: InferenceSettings,
  send: Transport
): Inference {
  const { protocol, model, endpoint, token } = settings;
  if (!model?.trim() || !endpoint)
    throw new Error('Missing inference model or endpoint');
  if (protocol !== 'chat-completions' && protocol !== 'ollama')
    throw new Error('Unsupported inference protocol');
  const url = parseEndpoint(endpoint);
  const limit =
    protocol === 'ollama'
      ? { options: { num_predict: MAX_TOKENS } }
      : { max_tokens: MAX_TOKENS };
  return async (messages) => {
    const response = await send(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ model, messages, stream: false, ...limit }),
    }).catch(() => {
      throw new Unavailable('Inference connection failed');
    });
    checkStatus(response);
    const data: unknown = await response.json().catch(() => {
      throw new Unavailable('Interrupted inference response');
    });
    return answerOf(protocol, data);
  };
}
