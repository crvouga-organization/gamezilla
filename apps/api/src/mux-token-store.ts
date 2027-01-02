import { crash } from '@platform/assert-shared/crash';
import { readSocketNote } from '@platform/pubsub-websocket-server/attachment-store';
import type { HubDurableObjectState } from '@platform/pubsub-websocket-server/durable-object-hub';

const MAX_CLOSED_MUX_CONNS = 1_024;

export class MuxTokenStore {
  private readonly tokens = new Map<string, string>();
  private readonly openConns = new Set<string>();
  private readonly closedConns = new Set<string>();

  constructor(
    private readonly ctx: Pick<HubDurableObjectState, 'getWebSockets'>
  ) {}

  open(connId: string, token: string | undefined): void {
    crash(connId.length > 0, 'mux token connection id');
    this.closedConns.delete(connId);
    this.openConns.add(connId);
    if (token !== undefined && token.length > 0) this.tokens.set(connId, token);
  }

  close(connId: string): void {
    crash(connId.length > 0, 'mux token connection id');
    if (this.closedConns.size >= MAX_CLOSED_MUX_CONNS) this.closedConns.clear();
    this.closedConns.add(connId);
    this.openConns.delete(connId);
    this.tokens.delete(connId);
  }

  get(connId: string): string | undefined {
    return this.tokens.get(connId);
  }

  set(connId: string, token: string): void {
    crash(connId.length > 0, 'mux token connection id');
    crash(token.length > 0, 'mux token value');
    if (!this.isLive(connId)) return;
    this.tokens.set(connId, token);
  }

  delete(connId: string): void {
    crash(connId.length > 0, 'mux token clear connection id');
    this.tokens.delete(connId);
  }

  private isLive(connId: string): boolean {
    if (this.closedConns.has(connId)) return false;
    if (this.openConns.has(connId)) return true;
    const live = this.ctx
      .getWebSockets(connId)
      .some((ws) => readSocketNote(ws)?.mux === true);
    if (live) this.openConns.add(connId);
    return live;
  }
}
