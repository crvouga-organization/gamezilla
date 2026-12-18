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
