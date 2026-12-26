import {
  type ActorDefinition,
  type ActorRef,
  MAX_ACTOR_PENDING,
  openActor,
} from '@platform/actor-shared/actor';

type Send = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Post = { url: string; headers: [string, string][]; body: string };
type Reply =
  | { networkError: string }
  | {
      status: number;
      statusText: string;
      headers: [string, string][];
      body: Blob | null;
    };
type Channel = ActorRef<Post | null, Reply | null>;

function headers(value: unknown): value is [string, string][] {
  return (
    Array.isArray(value) &&
    value.every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((part: unknown) => typeof part === 'string')
    )
  );
}

function endpoint(input: string) {
  if (typeof URL.canParse !== 'function' || !URL.canParse(input)) return false;
  const url = new URL(input);
  return (
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    (url.pathname === '/api/query' || url.pathname === '/api/mutations')
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPost(value: unknown): value is Post | null {
  if (value === null) return true;
  if (!record(value)) return false;
  const { url, body, headers: pairs } = value;
  return (
    typeof url === 'string' &&
    endpoint(url) &&
    typeof body === 'string' &&
    headers(pairs) &&
    new Headers(pairs).has('x-sync-protocol')
  );
}

function isReply(value: unknown): value is Reply | null {
  if (value === null) return true;
  if (!record(value)) return false;
  if ('networkError' in value) return typeof value['networkError'] === 'string';
  const { status, statusText, body, headers: pairs } = value;
  return (
    Number.isInteger(status) &&
    typeof statusText === 'string' &&
    (body === null || body instanceof Blob) &&
    headers(pairs)
  );
}

export function syncPost(
  send: Send
): ActorDefinition<Post | null, Reply | null> {
  return {
    name: 'sync-post',
    concurrency: 6,
    input: isPost,
    output: isReply,
    create:
      () =>
      async (task, { signal }) => {
        if (!task) return null;
        try {
          const response = await send(task.url, {
            method: 'POST',
            headers: task.headers,
            body: task.body,
            signal,
          });
          return {
            status: response.status,
            statusText: response.statusText,
            headers: Array.from(response.headers),
            body: response.body === null ? null : await response.blob(),
          };
        } catch (error) {
          return {
            networkError:
              error instanceof Error ? error.message : 'Fetch failed',
          };
        }
      },
  };
}

function request(input: RequestInfo | URL, init?: RequestInit): Post | null {
  if (
    typeof input !== 'string' ||
    init?.method !== 'POST' ||
    typeof init.body !== 'string' ||
    !endpoint(input)
  )
    return null;
  if (
    Object.keys(init).some(
      (key) => !['method', 'headers', 'body', 'signal'].includes(key)
    )
  )
    return null;
  const fields = new Headers(init.headers);
  if (!fields.has('x-sync-protocol')) return null;
  return { url: input, body: init.body, headers: Array.from(fields) };
}

export function browserSyncFetch(send: Send) {
  let channel: Channel | undefined;
  let ready = false;
  let disabled = false;
  function dispose() {
    disabled = true;
    ready = false;
    channel?.stop();
    channel = undefined;
  }
  function warm() {
    if (disabled || channel) return;
    try {
      channel = openActor(syncPost(send));
      if (!channel.remote) {
        dispose();
        return;
      }
      void channel.ask(null).then(() => {
        ready = !disabled;
      }, dispose);
    } catch {
      dispose();
    }
  }
  const fetch: Send = async (input, init) => {
    if (disabled) return send(input, init);
    const task = request(input, init);
    if (task === null) return send(input, init);
    init?.signal?.throwIfAborted();
    if (!channel) warm();
    if (!ready || !channel || channel.pending() >= MAX_ACTOR_PENDING)
      return send(input, init);
    const signal = init?.signal;
    const result = await channel
      .ask(task, signal ? { signal } : {})
      .catch((error: unknown) => {
        if (!signal?.aborted) dispose();
        throw error;
      });
    if (!result) throw new Error('Missing sync response');
    if ('networkError' in result) throw new TypeError(result.networkError);
    return new Response(result.body, result);
  };
  return { fetch, dispose, warm };
}
