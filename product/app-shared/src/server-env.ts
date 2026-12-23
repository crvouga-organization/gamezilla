import type { FeatureFlagOverrides } from '@product/app-config-shared/feature-flags';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import type { OpenSqlClient } from '@product/sub-shared/sync';
import type { AuthProviderModule } from '@platform/auth-shared/auth-provider-module';
import type { MembershipProviders } from '@platform/billing-shared/providers';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Kv } from '@platform/kv-shared/interface';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { EventContract } from '@platform/observability-shared/event-contract';
import type { PendingTelemetryEvent } from '@platform/observability-shared/event-outbox';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { DeploymentProtection } from './env';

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
  readonly blob: ObjectStore;
  readonly billing: MembershipProviders | null;
  readonly secrets: SecretStore;
  readonly auth: AuthProviderModule;
  readonly moderation: ModerationRules;
  readonly protection: DeploymentProtection;
  readonly adminAccountIds?: readonly string[];
  readonly usageLimitsJson?: string;
  readonly featureFlags?: FeatureFlagOverrides;
  readonly serverUrl: string | null;
  readonly observabilityCollectorUrl?: string | null;
  readonly observabilityLogsUrl?: string | null;
  readonly observabilityMetricsUrl?: string | null;
  readonly observabilityEnvironment?: string;
  readonly observabilityCollectorToken?: string | null;
  readonly observabilityCollectorUser?: string | null;
  readonly ingestBrowserMetrics?: (payload: ArrayBuffer) => Promise<Response>;
  readonly skipDatabaseUrlPolicy: boolean;
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};
