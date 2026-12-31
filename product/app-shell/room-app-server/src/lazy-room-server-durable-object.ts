import { crash } from '@platform/assert-shared/crash';
import { installPingAutoResponse } from '@platform/room-adapter-durable-object-server/ping-auto-response';
import type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@platform/room-adapter-durable-object-shared/types';

export type {
  DurableObjectClass,
  DurableObjectInstance,
  DurableObjectInstanceState,
};

const ROOM_MODULE_NAME_RE = /^[a-z]+(?:-[a-z]+)*$/;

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
  readonly holdsEntries: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidDisconnectIdentity(value: unknown): boolean {
  return (
    value === null || (typeof value === 'string' && value.trim().length > 0)
  );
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
  return {
    moduleName,
    topic,
    grants,
    holdsEntries: raw['held'] !== undefined,
  };
}

function leavesNobodyBehind(
  ctx: DurableObjectInstanceState,
  ws: WebSocket
): boolean {
  const attached = readColdAttachment(ws);
  if (attached === null) return true;
  return (
    !attached.holdsEntries &&
    ctx.getWebSockets(attached.moduleName).every((other) => other === ws)
  );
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

function coldServiceModuleName(request: Request): string | null {
  if (request.method !== 'POST') return null;
  const url = new URL(request.url);
  if (url.pathname !== '/room-service') return null;
  const moduleName = url.searchParams.get('module')?.trim() ?? '';
  const topic = url.searchParams.get('topic')?.trim() ?? '';
  return ROOM_MODULE_NAME_RE.test(moduleName) && topic.length > 0
    ? moduleName
    : null;
}

function coldEmptyServiceAnswer(
  body: Record<string, unknown>
): Response | null {
  if (body['operation'] === 'authority') {
    return Response.json({ authority: false });
  }
  if (
    body['operation'] === 'disconnect' &&
    isValidDisconnectIdentity(body['identity'])
  ) {
    return new Response(null, { status: 204 });
  }
  return null;
}

async function tryColdServiceFetch<Env>(
  ctx: DurableObjectInstanceState,
  request: Request,
  coldOptions: LazyRoomColdOptions<Env> | undefined
): Promise<Response | null> {
  const moduleName = coldServiceModuleName(request);
  if (moduleName === null) return null;
  const empty = ctx.getWebSockets(moduleName).length === 0;
  const hasAuthorityGrants = coldOptions?.hasAuthorityGrants;
  const canInspectHibernated =
    hasAuthorityGrants !== undefined &&
    hasAuthorityGrants(moduleName, []) !== undefined;
  if (!empty && !canInspectHibernated) return null;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  if (!isRecord(body)) return null;
  const answer = empty
    ? coldEmptyServiceAnswer(body)
    : body['operation'] === 'authority' && hasAuthorityGrants !== undefined
      ? Response.json({
          authority: hasOtherAuthoritySocket({
            ctx,
            moduleName,
            hasAuthorityGrants,
          }),
        })
      : null;
  if (answer !== null) await request.body?.cancel().catch(() => undefined);
  return answer;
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

function createRoomLoader<Env>(
  loadCtor: () => Promise<DurableObjectClass<Env>>,
  ctx: DurableObjectInstanceState,
  env: Env
) {
  let pending: Promise<DurableObjectInstance> | undefined;
  return {
    peek: () => pending,
    load() {
      pending ??= loadCtor()
        .then((Ctor) => {
          const inner = new Ctor(ctx, env);
          crash(
            typeof inner.fetch === 'function',
            'Loaded room must handle fetch requests'
          );
          return inner;
        })
        .catch((error: unknown) => {
          pending = undefined;
          throw error;
        });
      return pending;
    },
  };
}

export function createLazyRoomServerDurableObject<Env>(
  load: () => Promise<DurableObjectClass<Env>>,
  coldOptions?: LazyRoomColdOptions<Env>
): DurableObjectClass<Env> {
  const loadCtor = createCtorLoader(load);
  return class LazyRoomServerDurableObject implements DurableObjectInstance {
    private readonly room: ReturnType<typeof createRoomLoader<Env>>;

    constructor(
      private readonly ctx: DurableObjectInstanceState,
      private readonly env: Env
    ) {
      crash(
        typeof ctx.getWebSockets === 'function',
        'Room requires hibernatable socket access'
      );
      this.room = createRoomLoader(loadCtor, ctx, env);
      installPingAutoResponse(ctx);
    }

    async fetch(request: Request): Promise<Response> {
      if (this.room.peek() === undefined) {
        const fast = await tryColdServiceFetch(this.ctx, request, coldOptions);
        if (fast !== null) return fast;
      }
      return (await this.room.load()).fetch(request);
    }

    async alarm(): Promise<void> {
      await (await this.room.load()).alarm?.();
    }

    async webSocketMessage(
      ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      await (await this.room.load()).webSocketMessage?.(ws, message);
    }

    async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
      await (await this.room.load()).webSocketError?.(ws, error);
    }

    async webSocketClose(
      ws: WebSocket,
      code: number,
      reason: string
    ): Promise<void> {
      if (this.room.peek() === undefined && leavesNobodyBehind(this.ctx, ws))
        notifyColdAuthorityClose(this.ctx, this.env, ws, coldOptions);
      else await (await this.room.load()).webSocketClose?.(ws, code, reason);
    }
  };
}
