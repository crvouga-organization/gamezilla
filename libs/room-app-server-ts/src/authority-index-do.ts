import {
  type AuthorityIndexSeedRequest,
  type AuthorityIndexSetRequest,
  parseAuthorityIndexRequest,
} from '@libs/room-app-shared-ts/authority-index';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';

const AUTHORITY_INITIALIZED_KEY = 'authority:initialized';
const AUTHORITY_TOPIC_PREFIX = 'authority:topic:';

export type AuthorityIndexState = {
  loaded: boolean;
  initialized: boolean;
  readonly activeTopics: Set<string>;
};

export function createAuthorityIndexState(): AuthorityIndexState {
  return {
    loaded: false,
    initialized: false,
    activeTopics: new Set<string>(),
  };
}

async function ensureIndexLoaded(
  ctx: DurableObjectInstanceState,
  state: AuthorityIndexState
): Promise<void> {
  if (state.loaded) return;
  await ctx.blockConcurrencyWhile(async () => {
    if (state.loaded) return;
    const [initialized, entries] = await Promise.all([
      ctx.storage.get<boolean>(AUTHORITY_INITIALIZED_KEY),
      ctx.storage.list<boolean>({ prefix: AUTHORITY_TOPIC_PREFIX }),
    ]);
    state.initialized = initialized === true;
    state.activeTopics.clear();
    for (const [key, value] of entries) {
      if (value !== true) continue;
      const topic = key.slice(AUTHORITY_TOPIC_PREFIX.length);
      if (topic.length > 0) state.activeTopics.add(topic);
    }
    state.loaded = true;
  });
}

async function applyAuthoritySet(
  ctx: DurableObjectInstanceState,
  state: AuthorityIndexState,
  req: AuthorityIndexSetRequest
): Promise<Response> {
  if (req.online) {
    const needsWrite = !state.initialized || !state.activeTopics.has(req.topic);
    state.initialized = true;
    state.activeTopics.add(req.topic);
    if (needsWrite) {
      await ctx.storage.put({
        [AUTHORITY_INITIALIZED_KEY]: true,
        [`${AUTHORITY_TOPIC_PREFIX}${req.topic}`]: true,
      });
    }
    return new Response(null, { status: 204 });
  }
  const hadTopic = state.activeTopics.delete(req.topic);
  const wasInitialized = state.initialized;
  state.initialized = true;
  const ops: Promise<unknown>[] = [];
  if (hadTopic) {
    ops.push(ctx.storage.delete(`${AUTHORITY_TOPIC_PREFIX}${req.topic}`));
  }
  if (!wasInitialized) {
    ops.push(ctx.storage.put(AUTHORITY_INITIALIZED_KEY, true));
  }
  if (ops.length > 0) await Promise.all(ops);
  return new Response(null, { status: 204 });
}

async function applyAuthoritySeed(
  ctx: DurableObjectInstanceState,
  state: AuthorityIndexState,
  req: AuthorityIndexSeedRequest
): Promise<Response> {
  const writes: Record<string, unknown> = {
    [AUTHORITY_INITIALIZED_KEY]: true,
  };
  state.initialized = true;
  for (const topic of req.active) {
    if (topic.length === 0) continue;
    state.activeTopics.add(topic);
    writes[`${AUTHORITY_TOPIC_PREFIX}${topic}`] = true;
  }
  await ctx.storage.put(writes);
  return new Response(null, { status: 204 });
}

export async function handleAuthorityIndexRequest(
  ctx: DurableObjectInstanceState,
  state: AuthorityIndexState,
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = parseAuthorityIndexRequest(raw);
  if (parsed === null) {
    return new Response(null, { status: 400 });
  }
  await ensureIndexLoaded(ctx, state);
  if (parsed.operation === 'query') {
    const active = parsed.topics.filter((topic) =>
      state.activeTopics.has(topic)
    );
    return Response.json({
      initialized: state.initialized,
      active,
    });
  }
  if (parsed.operation === 'set') {
    return applyAuthoritySet(ctx, state, parsed);
  }
  return applyAuthoritySeed(ctx, state, parsed);
}
