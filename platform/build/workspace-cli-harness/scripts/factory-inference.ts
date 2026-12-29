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

const MAX_TOKENS = 4096;
const MAX_ANSWER = 32_000;
const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);

function checkStatus({ ok, status }: Response): void {
  if (status === 429) throw new Unavailable('Inference throttled', true);
  if (status >= 500 || status === 408)
    throw new Unavailable('Inference unavailable');
  if ([400, 413, 422].includes(status))
    throw new InvalidProposal(`Inference refused the request (${status})`);
  if (!ok) throw new Error(`Inference HTTP ${status}`);
}

function parseEndpoint(endpoint: string): URL {
  const url = new URL(endpoint);
  const secure =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
  if (!secure || url.username || url.password || url.search || url.hash)
    throw new Error(
      'Expected an HTTPS or loopback inference endpoint without credentials or query parameters'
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
  const answer = field(message, 'content');
  if (typeof answer !== 'string' || !answer || answer.length > MAX_ANSWER)
    throw new InvalidProposal('Empty or oversized inference answer');
  return answer;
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
