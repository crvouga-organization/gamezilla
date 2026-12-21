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

const ROOM_MODULE_NAME_RE = /^[a-z]+(?:-[a-z]+)*$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidDisconnectIdentity(value: unknown): boolean {
  return (
    value === null || (typeof value === 'string' && value.trim().length > 0)
  );
}

function emptyServiceModuleName(request: Request): string | null {
  if (request.method !== 'POST') return null;
  const url = new URL(request.url);
  if (url.pathname !== '/room-service') return null;
  const moduleName = url.searchParams.get('module')?.trim() ?? '';
  const topic = url.searchParams.get('topic') ?? '';
  return ROOM_MODULE_NAME_RE.test(moduleName) && topic.length > 0
    ? moduleName
    : null;
}

function emptyServiceAnswer(body: unknown): Response | null {
  if (!isPlainRecord(body)) return null;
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

async function coldEmptyServiceResponse(
  ctx: DurableObjectInstanceState,
  request: Request
): Promise<Response | null> {
  const moduleName = emptyServiceModuleName(request);
  if (moduleName === null || ctx.getWebSockets(moduleName).length > 0) {
    return null;
  }
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  const answer = emptyServiceAnswer(body);
  if (answer !== null) await request.body?.cancel().catch(() => undefined);
  return answer;
}

export function createLazyRoomServerDurableObject<Env>(
  load: () => Promise<DurableObjectClass<Env>>
): DurableObjectClass<Env> {
  let ctorPromise: Promise<DurableObjectClass<Env>> | undefined;
  const loadCtor = (): Promise<DurableObjectClass<Env>> => {
    ctorPromise ??= load().catch((error: unknown) => {
      ctorPromise = undefined;
      throw error;
    });
    return ctorPromise;
  };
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
        const fast = await coldEmptyServiceResponse(this.ctx, request);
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
      if (this.innerPromise === undefined) return;
      await (await this.innerPromise).webSocketClose?.(ws, code, reason);
    }
  };
}
