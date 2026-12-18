import {
  type DurableObjectInstance,
  type DurableObjectInstanceState,
  installPingAutoResponse,
} from '@libs/room-app-server-ts/ping-auto-response';
import type { RoomWorkerEnv } from './room-runtime';

export class RoomServer implements DurableObjectInstance {
  private readonly ctx: DurableObjectInstanceState;
  private readonly env: RoomWorkerEnv;
  private inner: DurableObjectInstance | undefined;
  private innerPending: Promise<DurableObjectInstance> | undefined;

  constructor(ctx: DurableObjectInstanceState, env: RoomWorkerEnv) {
    this.ctx = ctx;
    this.env = env;
    installPingAutoResponse(ctx);
  }

  private ensureInner(): Promise<DurableObjectInstance> {
    if (this.inner !== undefined) return Promise.resolve(this.inner);
    this.innerPending ??= import('./room-runtime')
      .then(({ RoomServerRuntime }) => {
        const instance = new RoomServerRuntime(this.ctx, this.env);
        this.inner = instance;
        return instance;
      })
      .catch((error: unknown) => {
        this.innerPending = undefined;
        throw error;
      });
    return this.innerPending;
  }

  async alarm(): Promise<void> {
    const inner = await this.ensureInner();
    await inner.alarm?.();
  }

  async fetch(request: Request): Promise<Response> {
    const inner = await this.ensureInner();
    return inner.fetch(request);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    const inner = await this.ensureInner();
    await inner.webSocketMessage(ws, message);
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    const inner = await this.ensureInner();
    await inner.webSocketError(ws, error);
  }

  webSocketClose(ws: WebSocket): void {
    this.inner?.webSocketClose(ws);
  }
}
