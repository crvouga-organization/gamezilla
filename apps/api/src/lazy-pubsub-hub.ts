import type { PubSubHub as Hub } from './pubsub-hub';

export class PubSubHub {
  private readonly args: ConstructorParameters<typeof Hub>;
  private instance: Promise<Hub> | undefined;

  constructor(...args: ConstructorParameters<typeof Hub>) {
    this.args = args;
  }

  private load(): Promise<Hub> {
    this.instance ??= import('./pubsub-hub')
      .then(({ PubSubHub: Build }) => new Build(...this.args))
      .catch((error: unknown) => {
        this.instance = undefined;
        throw error;
      });
    return this.instance;
  }

  async fetch(request: Request): Promise<Response> {
    return (await this.load()).fetch(request);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    return (await this.load()).webSocketMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    return (await this.load()).webSocketClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    return (await this.load()).webSocketError(ws);
  }
}
