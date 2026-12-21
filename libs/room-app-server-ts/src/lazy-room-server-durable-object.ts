import { installPingAutoResponse } from '@pkgs/room-adapter-durable-object-server-ts/ping-auto-response';
import type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';

export type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
};

export type LazyRoomColdOptions<Env> = {
  readonly hasAuthorityGrants?: (
    moduleName: string,
    grants: readonly string[]
  ) => boolean | undefined;
  readonly onAuthorityChange?: (
    env: Env,
    topic: string,
    online: boolean
  ) => Promise<void>;
};

type ColdAttachment = {
  readonly moduleName: string;
  readonly topic: string;
  readonly grants: readonly string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

type HibernatableWebSocket = WebSocket & {
  deserializeAttachment(): unknown;
};

function isHibernatableWebSocket(ws: WebSocket): ws is HibernatableWebSocket {
  return (
    'deserializeAttachment' in ws &&
    typeof ws.deserializeAttachment === 'function'
  );
}

function readColdAttachment(ws: WebSocket): ColdAttachment | null {
  if (!isHibernatableWebSocket(ws)) return null;
  const raw: unknown = ws.deserializeAttachment();
  if (!isRecord(raw)) return null;
  const moduleName = raw['moduleName'];
  const topic = raw['topic'];
  if (typeof moduleName !== 'string' || moduleName.length === 0) return null;
  if (typeof topic !== 'string' || topic.length === 0) return null;
  const rawGrants = raw['grants'];
  const grants = Array.isArray(rawGrants)
    ? rawGrants.filter((entry): entry is string => typeof entry === 'string')
    : [];
  return { moduleName, topic, grants };
}

function isAuthorityProbeBody(body: unknown): boolean {
  return isRecord(body) && body['operation'] === 'authority';
}

function hasOtherAuthoritySocket(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly moduleName: string;
  readonly exclude?: WebSocket;
  readonly hasAuthorityGrants: NonNullable<
    LazyRoomColdOptions<unknown>['hasAuthorityGrants']
  >;
}): boolean {
  for (const socket of args.ctx.getWebSockets(args.moduleName)) {
    if (socket === args.exclude) continue;
    const attached = readColdAttachment(socket);
    if (
      attached !== null &&
      args.hasAuthorityGrants(args.moduleName, attached.grants) === true
    ) {
      return true;
    }
  }
  return false;
}

async function tryColdAuthorityFetch<Env>(
  ctx: DurableObjectInstanceState,
  request: Request,
  coldOptions: LazyRoomColdOptions<Env> | undefined
): Promise<Response | null> {
  const hasAuthorityGrants = coldOptions?.hasAuthorityGrants;
  if (hasAuthorityGrants === undefined || request.method !== 'POST') {
    return null;
  }
  const url = new URL(request.url);
  if (url.pathname !== '/room-service') return null;
  const moduleName = url.searchParams.get('module')?.trim() ?? '';
  const topic = url.searchParams.get('topic')?.trim() ?? '';
  if (moduleName.length === 0 || topic.length === 0) return null;
  if (hasAuthorityGrants(moduleName, []) === undefined) return null;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  if (!isAuthorityProbeBody(body)) return null;
  const authority = hasOtherAuthoritySocket({
    ctx,
    moduleName,
    hasAuthorityGrants,
  });
  return Response.json({ authority });
}

function notifyColdAuthorityClose<Env>(
  ctx: DurableObjectInstanceState,
  env: Env,
  ws: WebSocket,
  coldOptions: LazyRoomColdOptions<Env> | undefined
): void {
  const onAuthorityChange = coldOptions?.onAuthorityChange;
  const hasAuthorityGrants = coldOptions?.hasAuthorityGrants;
  if (onAuthorityChange === undefined || hasAuthorityGrants === undefined) {
    return;
  }
  const attached = readColdAttachment(ws);
  if (attached === null) return;
  if (hasAuthorityGrants(attached.moduleName, attached.grants) !== true) {
    return;
  }
  if (
    hasOtherAuthoritySocket({
      ctx,
      moduleName: attached.moduleName,
      exclude: ws,
      hasAuthorityGrants,
    })
  ) {
    return;
  }
  ctx.waitUntil(
    onAuthorityChange(env, attached.topic, false).catch(() => undefined)
  );
}

function createCtorLoader<Env>(
  load: () => Promise<DurableObjectClass<Env>>
): () => Promise<DurableObjectClass<Env>> {
  let ctorPromise: Promise<DurableObjectClass<Env>> | undefined;
  return () => {
    ctorPromise ??= load().catch((error: unknown) => {
      ctorPromise = undefined;
      throw error;
    });
    return ctorPromise;
  };
}

export function createLazyRoomServerDurableObject<Env>(
  load: () => Promise<DurableObjectClass<Env>>,
  coldOptions?: LazyRoomColdOptions<Env>
): DurableObjectClass<Env> {
  const loadCtor = createCtorLoader(load);
  return class LazyRoomServerDurableObject implements DurableObjectInstance {
    private readonly ctx: DurableObjectInstanceState;
    private readonly env: Env;
    private innerPromise: Promise<DurableObjectInstance> | undefined;

    constructor(ctx: DurableObjectInstanceState, env: Env) {
      this.ctx = ctx;
      this.env = env;
      installPingAutoResponse(ctx);
    }

    private getInner(): Promise<DurableObjectInstance> {
      this.innerPromise ??= loadCtor()
        .then((Ctor) => new Ctor(this.ctx, this.env))
        .catch((error: unknown) => {
          this.innerPromise = undefined;
          throw error;
        });
      return this.innerPromise;
    }

    async fetch(request: Request): Promise<Response> {
      if (this.innerPromise === undefined) {
        const fast = await tryColdAuthorityFetch(
          this.ctx,
          request,
          coldOptions
        );
        if (fast !== null) return fast;
      }
      return (await this.getInner()).fetch(request);
    }

    async alarm(): Promise<void> {
      await (await this.getInner()).alarm?.();
    }

    async webSocketMessage(
      ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      await (await this.getInner()).webSocketMessage?.(ws, message);
    }

    async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
      await (await this.getInner()).webSocketError?.(ws, error);
    }

    async webSocketClose(
      ws: WebSocket,
      code: number,
      reason: string
    ): Promise<void> {
      if (this.innerPromise === undefined) {
        notifyColdAuthorityClose(this.ctx, this.env, ws, coldOptions);
        return;
      }
      await (await this.innerPromise).webSocketClose?.(ws, code, reason);
    }
  };
}
