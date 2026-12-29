import type { FramePort } from '@platform/clock-client/solid';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { ClipboardPort } from '@platform/device-shared/clipboard';
import type { HapticsPort } from '@platform/device-shared/haptics';
import type { MotionPreferencePort } from '@platform/device-shared/motion-preference';
import type { NetworkStatePort } from '@platform/device-shared/network-state';
import type { PushPort } from '@platform/device-shared/push';
import type { WindowFocusPort } from '@platform/device-shared/window-focus';
import type { Kv } from '@platform/kv-shared/interface';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { StoreBillingPort } from '@platform/payments-shared/store-billing-port';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { ClientTransport } from '@platform/room-shared/transport';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { OpenExternalUrl } from '@platform/ui-semantic-client/semantic-navigation';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { SessionIdentityPort } from '@platform/uuid-shared/session-identity';
import type { DirectMessages } from '@product/app-module-shared/direct-messages';
import type { Doorbells } from '@product/app-module-shared/doorbell';
import type {
  ChannelsCtx,
  OpenSqlClient,
  ServerHttp,
} from '@product/app-module-shared/sync';
import type { DevMenuPort } from '@product/app-root-shared/ports';
import type { SyncLeasePort } from '@product/app-root-shared/sync-lease-port';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import type { ClientPubSubArgs } from './create-client-pubsub';

type CreateRoomTransportArgs = {
  readonly topic: string;
  readonly module: string;
  readonly apiUrl: string;
  readonly identity: string;
  readonly installId: string;
  readonly clientId: string;
  readonly getSessionToken: () => string | null | Promise<string | null>;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly random: Random;
};

export type CreateRoomTransport = (
  args: CreateRoomTransportArgs
) => ClientTransport;

export type AnimationFramePort = FramePort;

type GeolocationCoords = {
  readonly latitude: number;
  readonly longitude: number;
};

export type GeolocationPort = {
  readonly getCurrentPosition: () => Promise<GeolocationCoords>;
};

type ShareLinkDetails = {
  readonly title?: string | undefined;
  readonly text?: string | undefined;
};

export function createNoopDevMenuPort(): DevMenuPort {
  return { registerItems: () => Promise.resolve() };
}

export type ClientEnv = {
  readonly motion: MotionPreferencePort;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly frame: AnimationFramePort;
  readonly createId: CreateId;
  readonly random: Random;
  readonly seed: bigint;
  readonly server: ServerHttp;
  readonly serverDemand?: ServerDemand;
  readonly events: PubSub;
  readonly directMessages: DirectMessages;
  readonly doorbells?: Doorbells;
  readonly createPubSub: (args: ClientPubSubArgs) => PubSub | null;
  readonly canSubscribe?: (topic: Topic, ctx: ChannelsCtx) => boolean;
  readonly openSqlClient: OpenSqlClient;
  readonly syncLease: SyncLeasePort;
  readonly sessionIdentity?: SessionIdentityPort;
  readonly reconcileIntervalMs?: number;
  readonly kv: Kv;
  readonly secureStorage: SecureStorageStore;
  readonly room: CreateRoomTransport;
  readonly network: NetworkStatePort;
  readonly lifecycle: AppLifecycle;
  readonly windowFocus?: WindowFocusPort;
  readonly clipboard: ClipboardPort;
  readonly haptics: HapticsPort;
  readonly audio: AudioPlaybackPort;
  readonly devMenu: DevMenuPort;
  readonly objectStore: ObjectStore;
  readonly serverUrl: string;
  readonly origin: () => string;
  readonly hardReload: (path: string) => void;
  readonly resetLocalStorage?: (returnTo?: string) => Promise<void>;
  readonly geolocation?: GeolocationPort;
  readonly push?: () => Promise<PushPort | null>;
  readonly createAuthClient: (http: ServerHttp) => AuthClientPort;
  readonly emailSignIn?: boolean;
  readonly openExternalUrl: OpenExternalUrl;
  readonly shareLink?: (
    path: string,
    details?: ShareLinkDetails
  ) => Promise<void>;
  readonly hostedBillingAvailable?: boolean;
  readonly storeBilling?: StoreBillingPort;
  readonly resolveDatabaseName: (args: { readonly userId: string }) => string;
  readonly moderation: ModerationRules;
};
