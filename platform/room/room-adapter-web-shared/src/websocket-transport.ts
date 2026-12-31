// @io-wall-ok network
import { Assert } from '@platform/assert-shared/assert';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { OrderedDecoder } from '@platform/pubsub-websocket-shared/ordered-decoder';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import { PONG_FRAME_TEXT } from '@platform/room-shared/wire';
import type { Random } from '@platform/uuid-shared/create-id';
import { closeRoomSocket } from './close-room-socket';
import type { HeartbeatState } from './heartbeat';
import {
  acknowledgeHeartbeat,
  clearHeartbeat,
  isPongWire,
  probeHeartbeat,
  raceWithTimeout,
  startHeartbeat,
} from './heartbeat';
import { ReconnectSchedule } from './reconnect-schedule';
import { decodeRoom, roomDecode } from './room-decode.actor';

const crash: Assert = Assert.crash();

export type WebSocketRoomTransportOptions = {
  url: string | (() => string | Promise<string>);
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  reconnectJitterMs?: number;
  heartbeatMs?: number;
  heartbeatTimeoutMs?: number;
  connectTimeoutMs?: number;
  urlResolveTimeoutMs?: number;
  timers: Timers;
  clock: Clock;
  onRoundTrip: (milliseconds: number) => void;
  random: Random;
};

type CloseOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

function closeSocketBestEffort(
  socket: WebSocket,
  reason: string
): CloseOutcome {
  try {
    closeRoomSocket(socket, reason);
    return { ok: true };
  } catch (error: unknown) {
    return { ok: false, error };
  }
}

export class WebSocketRoomTransport implements ClientTransport {
  private readonly urlOption: string | (() => string | Promise<string>);
  private readonly heartbeatMs: number;
  private readonly heartbeatTimeoutMs: number;
  private readonly connectTimeoutMs: number | undefined;
  private readonly urlResolveTimeoutMs: number;
  private readonly timers: Timers;
  private readonly clock: Clock;
  private readonly onRoundTrip: (milliseconds: number) => void;
  private readonly reconnectSchedule: ReconnectSchedule;

  private socket: WebSocket | null = null;
  private connectTimeout: unknown | null = null;
  private destroyed = false;
  private openGeneration = 0;
  private lastResolvedUrl = '';
  private messageHandlers = new Set<(raw: unknown) => void>();
  private frames: OrderedDecoder<unknown> | undefined;
  private readonly decoder = new TextDecoder();
  private handlerSets: ClientTransportHandlers[] = [];
  private readonly heartbeat: HeartbeatState = {
    interval: null,
    timeout: null,
    sentAt: null,
  };

  constructor(options: WebSocketRoomTransportOptions) {
    if (typeof options.url === 'string') {
      crash.nonEmptyString(options.url, 'WebSocketRoomTransport url required');
      this.lastResolvedUrl = options.url;
    }
    this.urlOption = options.url;
    this.heartbeatMs = options.heartbeatMs ?? 20_000;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 8_000;
    this.connectTimeoutMs = options.connectTimeoutMs;
    this.urlResolveTimeoutMs = options.urlResolveTimeoutMs ?? 10_000;
    this.timers = options.timers;
    this.clock = options.clock;
    this.onRoundTrip = options.onRoundTrip;
    this.reconnectSchedule = new ReconnectSchedule({
      baseMs: options.reconnectBaseMs ?? 500,
      maxMs: options.reconnectMaxMs ?? 30_000,
      jitterMs: options.reconnectJitterMs ?? 250,
      timers: options.timers,
      random: options.random,
      onDue: () => this.onReconnectDue(),
    });
  }

  get url(): string {
    return this.lastResolvedUrl;
  }

  private async resolveUrl(): Promise<string> {
    const resolved =
      typeof this.urlOption === 'function'
        ? await raceWithTimeout(
            Promise.resolve(this.urlOption()),
            this.urlResolveTimeoutMs,
            'WebSocketRoomTransport url resolve',
            this.timers
          )
        : this.urlOption;
    crash.nonEmptyString(resolved, 'WebSocketRoomTransport url required');
    this.lastResolvedUrl = resolved;
    return resolved;
  }

  get isConnected(): boolean {
    if (typeof WebSocket === 'undefined') return false;
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  connect(): void {
    if (this.destroyed) return;
    if (typeof WebSocket === 'undefined') {
      throw new Error('WebSocket global is not available');
    }
    this.openSocket();
  }

  sendJson(payload: unknown): void {
    const s = this.socket;
    if (s === null || s.readyState !== WebSocket.OPEN) return;
    s.send(JSON.stringify(payload));
  }

  subscribe(handler: (raw: unknown) => void): () => void {
    this.messageHandlers.add(handler);
    return () => {
      this.messageHandlers.delete(handler);
    };
  }

  onHandlers(h: ClientTransportHandlers): () => void {
    crash.record(h, 'WebSocketRoomTransport: handler set must be an object');
    this.handlerSets.push(h);
    return () => {
      this.handlerSets = this.handlerSets.filter((x) => x !== h);
    };
  }

  reconnectNow(): void {
    if (this.destroyed) return;
    crash.nonNegativeInteger(
      this.openGeneration,
      'WebSocketRoomTransport: openGeneration must be non-negative'
    );
    this.reconnectSchedule.reset();
    this.reopenSocket('reconnect now');
  }

  reconnect(): void {
    if (this.destroyed) return;
    this.reopenSocket('reconnect');
  }

  private reopenSocket(reason: string): void {
    crash.nonNegativeInteger(
      this.openGeneration,
      'WebSocketRoomTransport: openGeneration must be non-negative'
    );
    this.reconnectSchedule.cancel();
    this.openGeneration += 1;
    this.clearConnectTimeout();
    clearHeartbeat(this.heartbeat, this.timers);
    this.releaseSocket(reason);
    this.openSocket();
  }

  probeLiveness(): void {
    if (this.destroyed) return;
    if (!this.isConnected) {
      this.scheduleReconnect();
      return;
    }
    const s = this.socket;
    if (s === null) {
      this.scheduleReconnect();
      return;
    }
    probeHeartbeat({
      handles: this.heartbeat,
      clock: this.clock,
      timers: this.timers,
      getSocket: () => this.socket,
      heartbeatTimeoutMs: this.heartbeatTimeoutMs,
      onMissed: () => this.reconnect(),
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    crash.nonNegativeInteger(
      this.openGeneration,
      'WebSocketRoomTransport: openGeneration must be non-negative'
    );
    this.destroyed = true;
    this.frames?.stop();
    this.openGeneration += 1;
    this.clearConnectTimeout();
    clearHeartbeat(this.heartbeat, this.timers);
    this.reconnectSchedule.cancel();
    if (this.socket !== null) {
      closeRoomSocket(this.socket, 'transport destroyed');
      this.socket = null;
    }
    this.messageHandlers.clear();
    this.handlerSets = [];
  }

  private releaseSocket(reason: string): void {
    crash.nonEmptyString(
      reason,
      'WebSocketRoomTransport: socket release reason must be non-empty'
    );
    this.frames?.stop();
    const socket = this.socket;
    if (socket === null) return;
    this.socket = null;
    const outcome = closeSocketBestEffort(socket, reason);
    if (!outcome.ok) this.reportError(outcome.error);
  }

  private reportError(error: unknown): void {
    for (const h of this.handlerSets) {
      h.onError?.(error);
    }
  }

  private onReconnectDue(): void {
    if (this.destroyed) return;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.destroyed) return;
    crash.nonNegativeInteger(
      this.openGeneration,
      'Invalid socket generation before opening'
    );
    const generation = ++this.openGeneration;
    void (async () => {
      let resolved: string;
      try {
        resolved = await this.resolveUrl();
      } catch {
        if (!this.destroyed && generation === this.openGeneration) {
          this.scheduleReconnect();
        }
        return;
      }
      if (this.destroyed || generation !== this.openGeneration) return;
      this.attachSocket(resolved, generation);
    })();
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout === null) return;
    crash.ok(
      typeof this.timers.clearTimeout === 'function',
      'WebSocketRoomTransport: timers.clearTimeout must be a function'
    );
    this.timers.clearTimeout(this.connectTimeout);
    this.connectTimeout = null;
  }

  private onConnectTimeout(generation: number): void {
    crash.positiveInteger(
      generation,
      'WebSocketRoomTransport: connect timeout generation must be positive'
    );
    if (this.destroyed || generation !== this.openGeneration) return;
    this.connectTimeout = null;
    this.releaseSocket('connect timeout');
    for (const h of this.handlerSets) {
      h.onClose?.();
    }
    this.scheduleReconnect();
  }

  private onHeartbeatMissed(generation: number): void {
    if (this.destroyed || generation !== this.openGeneration) return;
    clearHeartbeat(this.heartbeat, this.timers);
    this.releaseSocket('heartbeat missed');
    for (const h of this.handlerSets) {
      h.onClose?.();
    }
    this.scheduleReconnect();
  }

  private armConnectTimeout(generation: number): void {
    crash.positiveInteger(
      generation,
      'WebSocketRoomTransport: arm connect timeout generation must be positive'
    );
    this.clearConnectTimeout();
    if (this.connectTimeoutMs === undefined) return;
    this.connectTimeout = this.timers.setTimeout(
      () => this.onConnectTimeout(generation),
      this.connectTimeoutMs
    );
  }

  private handleMessage(parsed: unknown): void {
    if (parsed === undefined) return;
    if (isPongWire(parsed)) {
      const elapsed = acknowledgeHeartbeat(
        this.heartbeat,
        this.clock,
        this.timers
      );
      if (elapsed !== null) this.onRoundTrip(elapsed);
      return;
    }
    for (const h of this.messageHandlers) {
      h(parsed);
    }
  }

  private createDecoder(
    ws: WebSocket,
    generation: number
  ): OrderedDecoder<unknown> {
    crash.positiveInteger(generation, 'decoder needs a live socket generation');
    this.frames?.stop();
    const frames = new OrderedDecoder(
      roomDecode,
      decodeRoom,
      (parsed) => {
        if (this.socket === ws && generation === this.openGeneration)
          this.handleMessage(parsed);
      },
      this.timers
    );
    this.frames = frames;
    return frames;
  }

  private attachSocket(resolved: string, generation: number): void {
    crash.nonEmptyString(
      resolved,
      'WebSocketRoomTransport: resolved WebSocket url must be non-empty'
    );
    crash.positiveInteger(
      generation,
      'WebSocketRoomTransport: attach socket generation must be positive'
    );
    if (this.destroyed || generation !== this.openGeneration) return;
    const ws = new WebSocket(resolved);
    const frames = this.createDecoder(ws, generation);
    this.socket = ws;
    this.armConnectTimeout(generation);

    ws.onopen = () => {
      if (this.destroyed || generation !== this.openGeneration) return;
      this.clearConnectTimeout();
      this.reconnectSchedule.reset();
      startHeartbeat({
        handles: this.heartbeat,
        clock: this.clock,
        timers: this.timers,
        getSocket: () => this.socket,
        heartbeatMs: this.heartbeatMs,
        heartbeatTimeoutMs: this.heartbeatTimeoutMs,
        onMissed: () => this.onHeartbeatMissed(generation),
      });
      for (const h of this.handlerSets) {
        h.onOpen?.();
      }
    };

    ws.onmessage = (ev: MessageEvent<string | ArrayBuffer>) => {
      if (this.destroyed || generation !== this.openGeneration) return;
      if (this.socket !== ws) return;
      const raw =
        typeof ev.data === 'string' ? ev.data : this.decoder.decode(ev.data);
      if (raw === PONG_FRAME_TEXT) return this.handleMessage(decodeRoom(raw));
      frames.receive(raw);
    };

    ws.onerror = () => {
      if (generation !== this.openGeneration) return;
      for (const h of this.handlerSets) {
        h.onError?.(new Error('WebSocket error'));
      }
    };

    ws.onclose = () => {
      frames.stop();
      if (this.destroyed || generation !== this.openGeneration) return;
      this.clearConnectTimeout();
      this.socket = null;
      clearHeartbeat(this.heartbeat, this.timers);
      for (const h of this.handlerSets) {
        h.onClose?.();
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed) return;
    this.reconnectSchedule.schedule();
  }
}
