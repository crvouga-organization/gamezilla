import type { PubSub } from '@platform/pubsub-shared/interface';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { HarnessCheckpointSqlFormat } from '@platform/test-console-shared/checkpoint';
import type { MultiAppSolidDomSession } from '@platform/ui-testing-solid-dom-client/multi-app-solid-dom-session';
import type Stripe from 'stripe';
import type { HarnessSql } from './sql-types';

export const HARNESS_START_MS = Date.parse('2024-06-01T00:00:00.000Z');

export type ProductUi =
  | {
      readonly kind: 'solid-dom';
      readonly session?: MultiAppSolidDomSession;
      readonly focusedActor: () => string | undefined;
      readonly runFor: (durationMs: number) => Promise<void>;
    }
  | {
      readonly kind: 'bun-webview';
      readonly webOrigin: string;
    };

export type ProductHttp =
  | { readonly kind: 'in-process' }
  | { readonly kind: 'localhost'; readonly origin: string }
  | {
      readonly kind: 'stack';
      readonly origin: string;
      readonly billingOrigin: string;
      readonly idpOrigins: { readonly google: string; readonly apple: string };
      readonly accountTag: string;
    };

export type ProductExtra = {
  readonly stackStripe?: Stripe;
  readonly checkpointSqlFormat?: HarnessCheckpointSqlFormat;
  readonly serverEvents?: PubSub;
  readonly serverRooms?: RoomServicePort;
  readonly chooseRoomDraws?: (
    topic: string,
    draws: readonly number[]
  ) => Promise<void>;
  readonly sql: HarnessSql;
  readonly ui: ProductUi;
  readonly http: ProductHttp;
  readonly drainServerHttp: { current: () => Promise<void> };
};

export type ProductHostName = 'in-process' | 'bun-webview';
