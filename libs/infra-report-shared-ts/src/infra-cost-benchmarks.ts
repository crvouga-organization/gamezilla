import {
  estimateVariableUnitCost,
  scaleUsage,
  sumUsage,
  type VariableCostBreakdownUsd,
  type WorkloadResourceUsage,
} from './infra-cost-model';

export type WorkloadId =
  | 'purely-local-game'
  | 'cold-anon-bootstrap'
  | 'warm-registered-bootstrap'
  | 'idle-connected-foreground-hour'
  | 'idle-connected-background-hour'
  | 'dormant-space-hour'
  | 'ordinary-multiplayer-game'
  | 'async-multiplayer-game'
  | 'matchmaking-search'
  | 'room-reconnect'
  | 'spectator-game-watch'
  | 'billing-entitlement-check';

export type WorkloadBenchmark = {
  readonly id: WorkloadId;
  readonly name: string;
  readonly unitLabel: string;
  readonly description: string;
  readonly before: WorkloadResourceUsage;
  readonly after: WorkloadResourceUsage;
  readonly optimizationSummary: string;
};

const ZERO_USAGE: WorkloadResourceUsage = {
  workerInvocations: 0,
  workerCpuMs: 0,
  doRequests: 0,
  doWebSocketMessages: 0,
  doActiveMs: 0,
  doKvReads: 0,
  doKvWrites: 0,
  doKvDeletes: 0,
  planetScaleQueries: 0,
  planetScaleWrites: 0,
  networkMessages: 0,
  networkBytes: 0,
  observabilityBytes: 0,
};

function usage(partial: Partial<WorkloadResourceUsage>): WorkloadResourceUsage {
  return { ...ZERO_USAGE, ...partial };
}

export const STANDARD_WORKLOAD_BENCHMARKS: readonly WorkloadBenchmark[] = [
  {
    id: 'purely-local-game',
    name: 'Purely local / single-player game',
    unitLabel: 'per completed local game',
    description:
      'Complete local single-player or pass-and-play game (rules, legal moves, AI, rendering, local SQLite persistence).',
    before: ZERO_USAGE,
    after: ZERO_USAGE,
    optimizationSummary:
      'Local-first room runtime executes all rules, AI, puzzles, and persistence locally with zero server calls.',
  },
  {
    id: 'cold-anon-bootstrap',
    name: 'Cold anonymous app bootstrap',
    unitLabel: 'per cold anonymous launch',
    description:
      'First visit with empty local SQLite: health check, anonymous identity creation, initial query sync, PubSub connect, device bootstrap.',
    before: usage({
      workerInvocations: 9,
      workerCpuMs: 54,
      doRequests: 4,
      doWebSocketMessages: 28,
      doActiveMs: 120_000,
      doKvReads: 30,
      doKvWrites: 57,
      planetScaleQueries: 36,
      planetScaleWrites: 5,
      networkMessages: 37,
      networkBytes: 42_000,
      observabilityBytes: 38_000,
    }),
    after: usage({
      workerInvocations: 5,
      workerCpuMs: 26,
      doRequests: 1,
      doWebSocketMessages: 28,
      doActiveMs: 80,
      planetScaleQueries: 20,
      planetScaleWrites: 2,
      networkMessages: 33,
      networkBytes: 34_000,
      observabilityBytes: 48,
    }),
    optimizationSummary:
      'Eliminated OPTIONS preflight server warmups, zeroed PubSubHub DO KV ops via WS attachments, removed 120s residency timer, and reduced trace sampling to 0.1%.',
  },
  {
    id: 'warm-registered-bootstrap',
    name: 'Warm registered user bootstrap',
    unitLabel: 'per warm launch / reload',
    description:
      'Returning signed-in user with populated local SQLite cache and valid session token.',
    before: usage({
      workerInvocations: 9,
      workerCpuMs: 52,
      doRequests: 4,
      doWebSocketMessages: 28,
      doActiveMs: 120_000,
      doKvReads: 30,
      doKvWrites: 57,
      planetScaleQueries: 34,
      planetScaleWrites: 6,
      networkMessages: 37,
      networkBytes: 18_500,
      observabilityBytes: 36_000,
    }),
    after: usage({
      workerInvocations: 3,
      workerCpuMs: 12,
      doRequests: 1,
      doWebSocketMessages: 28,
      doActiveMs: 60,
      planetScaleQueries: 10,
      networkMessages: 31,
      networkBytes: 8_400,
      observabilityBytes: 36,
    }),
    optimizationSummary:
      'Skipped redundant /identity/refresh within 30m warm-boot TTL (guarded by PubSub revocation + 401 trigger), deduplicated warm ensureDeviceMutation, cached bearer resolution, and sampled traces at 0.1%.',
  },
  {
    id: 'idle-connected-foreground-hour',
    name: 'Idle connected foreground tab (1 hour)',
    unitLabel: 'per foreground idle player-hour',
    description:
      'Visible browser tab sitting idle with active WebSocket connection and no gameplay actions.',
    before: usage({
      workerInvocations: 328,
      workerCpuMs: 980,
      doRequests: 248,
      doWebSocketMessages: 144,
      doActiveMs: 3_600_000,
      doKvReads: 240,
      planetScaleQueries: 600,
      planetScaleWrites: 240,
      networkMessages: 472,
      networkBytes: 245_000,
      observabilityBytes: 820_000,
    }),
    after: usage({
      workerInvocations: 2,
      workerCpuMs: 6,
      planetScaleQueries: 2,
      networkMessages: 2,
      networkBytes: 1_400,
      observabilityBytes: 32,
    }),
    optimizationSummary:
      'WS auto-response ping/pong incurs 0 DO requests/duration; removed PubSubHub 120s residency timer, raised push-covered session revalidation and reconcile backoff to 60 min (with instant PubSub revocation), and sampled traces at 0.1%.',
  },
  {
    id: 'idle-connected-background-hour',
    name: 'Idle connected background tab (1 hour)',
    unitLabel: 'per background idle player-hour',
    description: 'Hidden browser tab left open in the background for 1 hour.',
    before: usage({
      workerInvocations: 300,
      workerCpuMs: 850,
      doRequests: 240,
      doWebSocketMessages: 144,
      doActiveMs: 3_600_000,
      doKvReads: 240,
      planetScaleQueries: 540,
      planetScaleWrites: 240,
      networkMessages: 444,
      networkBytes: 210_000,
      observabilityBytes: 740_000,
    }),
    after: ZERO_USAGE,
    optimizationSummary:
      'Paused LiveSessionReporter and auth session revalidation while document is hidden; SubscriptionRuntime already pauses in background; WS auto-response handles keepalive at zero DO cost.',
  },
  {
    id: 'dormant-space-hour',
    name: 'Dormant multiplayer space (1 hour)',
    unitLabel: 'per dormant space-hour',
    description:
      'Existing multiplayer space with zero active players or scheduled alarms.',
    before: ZERO_USAGE,
    after: ZERO_USAGE,
    optimizationSummary:
      'Room Durable Objects hibernate and evict with zero active alarms or background polling when unoccupied.',
  },
  {
    id: 'ordinary-multiplayer-game',
    name: 'Ordinary completed multiplayer game (40 moves)',
    unitLabel: 'per completed multiplayer game',
    description:
      'Full 40-move competitive multiplayer game across two players including room sync, authoritative moves, game completion, and rating update.',
    before: usage({
      workerInvocations: 44,
      workerCpuMs: 260,
      doRequests: 88,
      doWebSocketMessages: 160,
      doActiveMs: 180_000,
      doKvReads: 160,
      doKvWrites: 124,
      planetScaleQueries: 220,
      planetScaleWrites: 128,
      networkMessages: 248,
      networkBytes: 310_000,
      observabilityBytes: 240_000,
    }),
    after: usage({
      workerInvocations: 2,
      workerCpuMs: 18,
      doRequests: 2,
      doWebSocketMessages: 120,
      doActiveMs: 1_200,
      doKvReads: 2,
      doKvWrites: 2,
      planetScaleQueries: 12,
      planetScaleWrites: 6,
      networkMessages: 124,
      networkBytes: 38_000,
      observabilityBytes: 140,
    }),
    optimizationSummary:
      'Authoritative SQLite Room DO executes all 40 live moves over WS with 0 PlanetScale queries, RAM-buffered 20-move coalesced batch rows (2 SQLite writes/game vs 40) backed by HMAC receipts + disconnect/alarm/terminal flush, and 0.1% tracing.',
  },
  {
    id: 'async-multiplayer-game',
    name: 'Asynchronous daily multiplayer game (30 moves over 5 days)',
    unitLabel: 'per completed async game',
    description:
      'Turn-based correspondence game spanning multiple days with hibernated DO between turns.',
    before: usage({
      workerInvocations: 34,
      workerCpuMs: 210,
      doRequests: 68,
      doWebSocketMessages: 90,
      doActiveMs: 360_000,
      doKvReads: 120,
      doKvWrites: 94,
      planetScaleQueries: 170,
      planetScaleWrites: 96,
      networkMessages: 158,
      networkBytes: 220_000,
      observabilityBytes: 180_000,
    }),
    after: usage({
      workerInvocations: 2,
      workerCpuMs: 16,
      doRequests: 2,
      doWebSocketMessages: 90,
      doActiveMs: 900,
      doKvReads: 20,
      doKvWrites: 20,
      planetScaleQueries: 12,
      planetScaleWrites: 6,
      networkMessages: 94,
      networkBytes: 29_000,
      observabilityBytes: 110,
    }),
    optimizationSummary:
      'Authoritative Room DO hibernates between daily turns with 0 PlanetScale queries per move, 25s idle-flush coalescing across quick exchanges (~20 SQLite rows/30 moves), and single O(1) Postgres finalization.',
  },
  {
    id: 'matchmaking-search',
    name: 'Matchmaking search & pair',
    unitLabel: 'per matchmaking pairing',
    description:
      'Player queues for ranked multiplayer, matches with opponent, and opens match room.',
    before: usage({
      workerInvocations: 4,
      workerCpuMs: 36,
      doRequests: 4,
      doWebSocketMessages: 8,
      doActiveMs: 120_000,
      doKvReads: 8,
      doKvWrites: 6,
      doKvDeletes: 2,
      planetScaleQueries: 18,
      planetScaleWrites: 8,
      networkMessages: 12,
      networkBytes: 14_000,
      observabilityBytes: 22_000,
    }),
    after: usage({
      workerInvocations: 3,
      workerCpuMs: 16,
      doRequests: 2,
      doWebSocketMessages: 8,
      doActiveMs: 120,
      doKvReads: 1,
      doKvWrites: 1,
      planetScaleQueries: 10,
      planetScaleWrites: 5,
      networkMessages: 10,
      networkBytes: 9_800,
      observabilityBytes: 140,
    }),
    optimizationSummary:
      'Bounded matchmakingFacts scan to recent 500 games, parallelized multiplayerRoomGrants, throttled room-ticket cleanup deletes, and removed PubSubHub KV churn.',
  },
  {
    id: 'room-reconnect',
    name: 'Room WebSocket reconnection (incremental catch-up)',
    unitLabel: 'per reconnect',
    description:
      'Player reconnects after transient network drop and receives incremental delta from last sequence.',
    before: usage({
      workerInvocations: 2,
      workerCpuMs: 14,
      doRequests: 3,
      doWebSocketMessages: 6,
      doActiveMs: 120_000,
      doKvReads: 12,
      doKvWrites: 3,
      doKvDeletes: 2,
      planetScaleQueries: 6,
      planetScaleWrites: 2,
      networkMessages: 8,
      networkBytes: 16_000,
      observabilityBytes: 12_000,
    }),
    after: usage({
      workerInvocations: 1,
      workerCpuMs: 6,
      doRequests: 1,
      doWebSocketMessages: 4,
      doActiveMs: 40,
      doKvReads: 1,
      planetScaleQueries: 2,
      planetScaleWrites: 1,
      networkMessages: 5,
      networkBytes: 4_800,
      observabilityBytes: 80,
    }),
    optimizationSummary:
      'Incremental seq delta welcome, shared welcome read across dependent connections, throttled ticket cleanup, and zero PubSub KV ops.',
  },
  {
    id: 'spectator-game-watch',
    name: 'Spectator watching 40-move game',
    unitLabel: 'per spectator-game',
    description:
      'Read-only spectator joins space and receives live move fan-out without mutating state.',
    before: usage({
      workerInvocations: 2,
      workerCpuMs: 12,
      doRequests: 2,
      doWebSocketMessages: 44,
      doActiveMs: 120_000,
      doKvReads: 44,
      doKvWrites: 4,
      doKvDeletes: 2,
      planetScaleQueries: 6,
      planetScaleWrites: 2,
      networkMessages: 46,
      networkBytes: 98_000,
      observabilityBytes: 14_000,
    }),
    after: usage({
      workerInvocations: 1,
      workerCpuMs: 5,
      doRequests: 1,
      doWebSocketMessages: 44,
      doActiveMs: 40,
      planetScaleQueries: 2,
      planetScaleWrites: 1,
      networkMessages: 45,
      networkBytes: 56_000,
      observabilityBytes: 90,
    }),
    optimizationSummary:
      'Shared welcome fan-out avoids per-spectator KV reads; spectator updates fan out over existing hibernatable WebSocket.',
  },
  {
    id: 'billing-entitlement-check',
    name: 'Subscription & entitlement check',
    unitLabel: 'per check',
    description:
      'Verify active membership/entitlement status from local-first synced summary.',
    before: usage({
      workerInvocations: 2,
      workerCpuMs: 12,
      doRequests: 1,
      doWebSocketMessages: 2,
      doActiveMs: 100,
      doKvReads: 2,
      planetScaleQueries: 5,
      networkMessages: 4,
      networkBytes: 3_600,
      observabilityBytes: 6_000,
    }),
    after: usage({
      workerInvocations: 1,
      workerCpuMs: 4,
      planetScaleQueries: 1,
      networkMessages: 1,
      networkBytes: 1_200,
      observabilityBytes: 40,
    }),
    optimizationSummary:
      'Cached bearer resolution + single-connection read path with ETag/hash not_modified short-circuit.',
  },
];

export const REPRESENTATIVE_MAU_MIX: Readonly<Record<WorkloadId, number>> = {
  'purely-local-game': 8,
  'cold-anon-bootstrap': 1,
  'warm-registered-bootstrap': 11,
  'idle-connected-foreground-hour': 2,
  'idle-connected-background-hour': 6,
  'dormant-space-hour': 10,
  'ordinary-multiplayer-game': 6,
  'async-multiplayer-game': 1,
  'matchmaking-search': 3,
  'room-reconnect': 2,
  'spectator-game-watch': 1,
  'billing-entitlement-check': 1,
};

export type WorkloadComparison = {
  readonly benchmark: WorkloadBenchmark;
  readonly beforeCost: VariableCostBreakdownUsd;
  readonly afterCost: VariableCostBreakdownUsd;
  readonly costReductionPct: number;
};

export function compareWorkloads(): readonly WorkloadComparison[] {
  return STANDARD_WORKLOAD_BENCHMARKS.map((benchmark) => {
    const beforeCost = estimateVariableUnitCost(benchmark.before);
    const afterCost = estimateVariableUnitCost(benchmark.after);
    const costReductionPct =
      beforeCost.totalVariableUsd > 0
        ? ((beforeCost.totalVariableUsd - afterCost.totalVariableUsd) /
            beforeCost.totalVariableUsd) *
          100
        : 0;
    return { benchmark, beforeCost, afterCost, costReductionPct };
  });
}

export function compositeMauUsage(
  phase: 'before' | 'after'
): WorkloadResourceUsage {
  const scaled = STANDARD_WORKLOAD_BENCHMARKS.map((b) =>
    scaleUsage(
      phase === 'before' ? b.before : b.after,
      REPRESENTATIVE_MAU_MIX[b.id]
    )
  );
  return sumUsage(scaled);
}
