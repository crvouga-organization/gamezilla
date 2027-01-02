import type { Topic } from './topic';

export type PubSubStatus = 'connected' | 'connecting' | 'down';

export type PubSubBatchMessage = {
  readonly topic: Topic;
  readonly data: unknown;
};

export type PubSubConnection = {
  readonly positions?: ReadonlyMap<Topic, string> | undefined;
  readonly returnWithinMs?: number | undefined;
};

type PubSubMuxSyncFallbackReason =
  | 'busy'
  | 'too_large'
  | 'unavailable'
  | 'closed'
  | 'timeout';

export type PubSubMuxSyncRequest =
  | {
      readonly op: 'sync.q';
      readonly batch: Readonly<Record<string, unknown>>;
      readonly ifSeq?: string;
    }
  | {
      readonly op: 'sync.m';
      readonly batch: Readonly<Record<string, unknown>>;
    };

export type PubSubMuxSyncResult =
  | {
      readonly kind: 'ok';
      readonly status: number;
      readonly results: unknown;
    }
  | {
      readonly kind: 'http';
      readonly reason: PubSubMuxSyncFallbackReason;
    }
  | {
      readonly kind: 'revoked';
      readonly reason: string;
      readonly epoch: number;
    };

export type LiveRequest = {
  supports(name: string): boolean;
  send(
    name: string,
    payload: Readonly<Record<string, unknown>>,
    options?: { readonly timeoutMs?: number; readonly signal?: AbortSignal }
  ): Promise<PubSubMuxSyncResult>;
};

export type PubSubMuxObsFrame =
  | {
      readonly op: 'obs.beat';
      readonly place: string;
      readonly activity: string;
      readonly game: string | null;
      readonly ts: number;
    }
  | { readonly op: 'obs.end' }
  | {
      readonly op: 'obs.tel';
      readonly sample: Readonly<Record<string, unknown>>;
    };

export type PubSubMuxAuthRevoked = {
  readonly reason: string;
  readonly epoch: number;
};

export type PubSubMuxSyncHttpInput = {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly queryPath: string;
  readonly mutationsPath: string;
  readonly body?: string | Uint8Array | undefined;
  readonly bearer: string | null;
};

export type PubSubMuxUnavailableReason =
  | 'cold_start'
  | 'pending_subscribe'
  | 'mux_not_granted'
  | 'reconnecting'
  | 'live_request_bypass';

export type PubSubMuxFallbackReason =
  | 'rebind'
  | 'closed'
  | 'too_large'
  | 'timeout'
  | 'busy'
  | 'unavailable';

export type PubSubMuxSyncHttpDetailedResult =
  | { readonly kind: 'response'; readonly response: Response }
  | { readonly kind: 'fallback'; readonly reason: PubSubMuxFallbackReason };

export interface PubSubMux {
  isEnabled(): boolean;
  unavailableReason?(): PubSubMuxUnavailableReason;
  syncRequest(
    request: PubSubMuxSyncRequest,
    options?: { readonly timeoutMs?: number }
  ): Promise<PubSubMuxSyncResult>;
  syncHttp?(input: PubSubMuxSyncHttpInput): Promise<Response | null>;
  syncHttpDetailed?(
    input: PubSubMuxSyncHttpInput
  ): Promise<PubSubMuxSyncHttpDetailedResult>;
  sendObs(frame: PubSubMuxObsFrame): boolean;
  rebindAuth(token: string): boolean;
  onObsFull(listener: () => void): () => void;
  onAuthRevoked(listener: (event: PubSubMuxAuthRevoked) => void): () => void;
}

export interface PubSub {
  publish(topic: Topic, data: unknown): Promise<void>;
  publishBatch?(messages: readonly PubSubBatchMessage[]): Promise<void>;
  subscribe(topic: Topic, handler: (data: unknown) => void): () => void;
  status(): PubSubStatus;
  connection?(): PubSubConnection | null;
  look?(how: 'now' | 'patiently'): Promise<boolean>;
  onStatus(cb: (s: PubSubStatus) => void): () => void;
  readonly mux?: PubSubMux | undefined;
  readonly liveRequest?: LiveRequest | undefined;
  close(): void;
}
