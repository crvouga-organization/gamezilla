import { installPingAutoResponse } from '@pkgs/room-adapter-durable-object-server-ts/ping-auto-response';
import type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';
import type { AuthorityIndexState } from './authority-index-do';

export type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
};

export type LazyRoomServerOptions<Env> = {
  readonly isKnownModule?: (moduleName: string) => boolean;
  readonly hasAuthorityGrants?: (
    moduleName: string,
    grants: readonly string[]
  ) => boolean;
  readonly onAuthorityChange?: (
    env: Env,
    topic: string,
    online: boolean
  ) => Promise<void> | void;
};

const AUTHORITY_INDEX_PATH = '/room-authority-index';

type HibernatableSocket = WebSocket & {
  deserializeAttachment(): unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isHibernatableSocket(ws: WebSocket): ws is HibernatableSocket {
  return (
    'deserializeAttachment' in ws &&
    typeof ws.deserializeAttachment === 'function'
  );
}

function readSocketMeta(ws: WebSocket): {
  readonly topic: string | null;
  readonly moduleName: string | null;
  readonly grants: readonly string[];
} {
  if (!isHibernatableSocket(ws)) {
    return { topic: null, moduleName: null, grants: [] };
  }
  const raw: unknown = ws.deserializeAttachment();
  if (!isRecord(raw)) return { topic: null, moduleName: null, grants: [] };
  const topic =
    typeof raw['topic'] === 'string' && raw['topic'].length > 0
      ? raw['topic']
      : null;
  const moduleName =
    typeof raw['moduleName'] === 'string' && raw['moduleName'].length > 0
      ? raw['moduleName']
      : null;
  const rawGrants = raw['grants'];
  const grants = Array.isArray(rawGrants)
    ? rawGrants.filter((entry): entry is string => typeof entry === 'string')
    : [];
  return { topic, moduleName, grants };
}

function hasHibernatedAuthority(
  ctx: DurableObjectInstanceState,
  moduleName: string,
  hasAuthorityGrants: (
    moduleName: string,
    grants: readonly string[]
  ) => boolean,
  excluding?: WebSocket
): boolean {
  for (const socket of ctx.getWebSockets(moduleName)) {
    if (socket === excluding) continue;
    if (hasAuthorityGrants(moduleName, readSocketMeta(socket).grants)) {
      return true;
    }
  }
  return false;
}

function serviceModuleForFastPath<Env>(
  request: Request,
  url: URL,
  options: LazyRoomServerOptions<Env> | undefined
): string | null {
  if (request.method !== 'POST' || url.pathname !== '/room-service') {
    return null;
  }
  const moduleName = url.searchParams.get('module')?.trim() ?? '';
  const topic = url.searchParams.get('topic')?.trim() ?? '';
  if (moduleName.length === 0 || topic.length === 0) return null;
  if (
    options?.isKnownModule !== undefined &&
    !options.isKnownModule(moduleName)
  ) {
    return null;
  }
  return moduleName;
}

async function tryColdServiceFastPath<Env>(
  ctx: DurableObjectInstanceState,
  request: Request,
  url: URL,
  options: LazyRoomServerOptions<Env> | undefined
): Promise<Response | null> {
  const moduleName = serviceModuleForFastPath(request, url, options);
  if (moduleName === null) return null;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  if (!isRecord(body)) return null;
  if (body['operation'] === 'authority') {
    const sockets = ctx.getWebSockets(moduleName);
    if (sockets.length === 0) return Response.json({ authority: false });
    if (options?.hasAuthorityGrants === undefined) return null;
    return Response.json({
      authority: hasHibernatedAuthority(
        ctx,
        moduleName,
        options.hasAuthorityGrants
      ),
    });
  }
  const identity = body['identity'];
  if (
    body['operation'] === 'disconnect' &&
    (identity === null || typeof identity === 'string') &&
    ctx.getWebSockets(moduleName).length === 0
  ) {
    return new Response(null, { status: 204 });
  }
  return null;
}

function notifyHibernatedClose<Env>(
  ctx: DurableObjectInstanceState,
  env: Env,
  ws: WebSocket,
  options: LazyRoomServerOptions<Env> | undefined
): void {
  if (
    options?.onAuthorityChange === undefined ||
    options.hasAuthorityGrants === undefined
  ) {
    return;
  }
  const { topic, moduleName, grants } = readSocketMeta(ws);
  if (
    topic === null ||
    moduleName === null ||
    !options.hasAuthorityGrants(moduleName, grants) ||
    hasHibernatedAuthority(ctx, moduleName, options.hasAuthorityGrants, ws)
  ) {
    return;
  }
  ctx.waitUntil(
    Promise.resolve()
      .then(() => options.onAuthorityChange?.(env, topic, false))
      .catch(() => undefined)
  );
}

function createRetryingLoader<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined;
  return () => {
    promise ??= load().catch((error: unknown) => {
      promise = undefined;
      throw error;
    });
    return promise;
  };
}

async function dispatchLazyFetch<Env>(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly request: Request;
  readonly hasInner: boolean;
  readonly getInner: () => Promise<DurableObjectInstance>;
  readonly getIndex: () => Promise<{
    readonly mod: typeof import('./authority-index-do');
    readonly state: AuthorityIndexState;
  }>;
  readonly options: LazyRoomServerOptions<Env> | undefined;
}): Promise<Response> {
  const url = new URL(args.request.url);
  if (url.pathname === AUTHORITY_INDEX_PATH && args.request.method === 'POST') {
    const { mod, state } = await args.getIndex();
    return mod.handleAuthorityIndexRequest(args.ctx, state, args.request);
  }
  if (!args.hasInner) {
    const fast = await tryColdServiceFastPath(
      args.ctx,
      args.request,
      url,
      args.options
    );
    if (fast !== null) return fast;
  }
  return (await args.getInner()).fetch(args.request);
}

function createLazyInstanceRuntime<Env>(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly env: Env;
  readonly loadCtor: () => Promise<DurableObjectClass<Env>>;
  readonly loadIndexMod: () => Promise<typeof import('./authority-index-do')>;
  readonly options: LazyRoomServerOptions<Env> | undefined;
}) {
  const { ctx, env, loadCtor, loadIndexMod, options } = args;
  let innerPromise: Promise<DurableObjectInstance> | undefined;
  let indexState: AuthorityIndexState | undefined;
  const getInner = (): Promise<DurableObjectInstance> => {
    innerPromise ??= loadCtor()
      .then((Ctor) => new Ctor(ctx, env))
      .catch((error: unknown) => {
        innerPromise = undefined;
        throw error;
      });
    return innerPromise;
  };
  const getIndex = async () => {
    const mod = await loadIndexMod();
    indexState ??= mod.createAuthorityIndexState();
    return { mod, state: indexState };
  };
  return {
    getInner,
    fetch: (request: Request) =>
      dispatchLazyFetch({
        ctx,
        request,
        hasInner: innerPromise !== undefined,
        getInner,
        getIndex,
        options,
      }),
    close: async (ws: WebSocket, code: number, reason: string) => {
      if (innerPromise === undefined) {
        notifyHibernatedClose(ctx, env, ws, options);
        return;
      }
      await (await innerPromise).webSocketClose?.(ws, code, reason);
    },
  };
}

export function createLazyRoomServerDurableObject<Env>(
  load: () => Promise<DurableObjectClass<Env>>,
  options?: LazyRoomServerOptions<Env>
): DurableObjectClass<Env> {
  const loadCtor = createRetryingLoader(load);
  const loadIndexMod = createRetryingLoader(
    () => import('./authority-index-do')
  );
  return class LazyRoomServerDurableObject implements DurableObjectInstance {
    private readonly runtime: ReturnType<typeof createLazyInstanceRuntime<Env>>;

    constructor(ctx: DurableObjectInstanceState, env: Env) {
      installPingAutoResponse(ctx);
      this.runtime = createLazyInstanceRuntime({
        ctx,
        env,
        loadCtor,
        loadIndexMod,
        options,
      });
    }

    fetch(request: Request): Promise<Response> {
      return this.runtime.fetch(request);
    }

    async alarm(): Promise<void> {
      await (await this.runtime.getInner()).alarm?.();
    }

    async webSocketMessage(
      ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      await (await this.runtime.getInner()).webSocketMessage?.(ws, message);
    }

    async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
      await (await this.runtime.getInner()).webSocketError?.(ws, error);
    }

    webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
      return this.runtime.close(ws, code, reason);
    }
  };
}
