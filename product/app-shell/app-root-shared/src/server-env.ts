import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Kv } from '@platform/kv-shared/interface';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { EventContract } from '@platform/observability-shared/event-contract';
import type { PendingTelemetryEvent } from '@platform/observability-shared/event-outbox';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { FeatureFlagOverrides } from '@product/app-config-shared/feature-flags';
import type { OpenSqlClient } from '@product/app-module-shared/sync';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import type { DeploymentProtection } from './env';

type TelemetryExport = {
  readonly urls: Readonly<Record<'traces' | 'logs' | 'metrics', string>>;
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};

export type EdgeCache = {
  readonly match: (url: string) => Promise<Response | undefined>;
  readonly put: (url: string, response: Response) => Promise<void>;
};

export type ServerEnv = {
  readonly deliverBusinessEvent?: (input: {
    readonly contract: EventContract;
    readonly event: PendingTelemetryEvent;
    readonly observedAtMs: number;
  }) => Promise<void>;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly random: () => number;
  readonly seed: bigint;
  readonly openSqlClient: OpenSqlClient;
  readonly events: PubSub | null;
  readonly kv: Kv | null;
  readonly edgeCache?: EdgeCache;
  readonly blob: ObjectStore;
  readonly billing: SubscriptionProviders | null;
  readonly secrets: SecretStore;
  readonly auth: AuthProviderModule;
  readonly moderation: ModerationRules;
  readonly protection: DeploymentProtection;
  readonly adminAccountIds?: readonly string[];
  readonly usageLimitsJson?: string;
  readonly featureFlags?: FeatureFlagOverrides;
  readonly serverUrl: string | null;
  readonly telemetryExport?: TelemetryExport;
  readonly observabilityEnvironment?: string;
  readonly ingestBrowserMetrics?: (payload: ArrayBuffer) => Promise<Response>;
  readonly skipDatabaseUrlPolicy: boolean;
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};
