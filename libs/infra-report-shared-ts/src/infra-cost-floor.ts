import {
  estimateVariableUnitCost,
  type WorkloadResourceUsage,
} from './infra-cost-model';

export type OperationWorkClass =
  | 'necessary'
  | 'local'
  | 'cached'
  | 'combined'
  | 'deferred'
  | 'eliminated';

export type OperationCostFloor = {
  readonly id: string;
  readonly operation: string;
  readonly workClass: OperationWorkClass;
  readonly irreducibleFloor: WorkloadResourceUsage;
  readonly currentMeasured: WorkloadResourceUsage;
  readonly limitingFactor: string;
};

const ZERO: WorkloadResourceUsage = {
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

function u(p: Partial<WorkloadResourceUsage>): WorkloadResourceUsage {
  return { ...ZERO, ...p };
}

export const OPERATION_COST_FLOORS: readonly OperationCostFloor[] = [
  {
    id: 'establish-auth-session',
    operation: 'Establish authenticated session',
    workClass: 'cached',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 3,
      planetScaleQueries: 1,
      networkMessages: 1,
      networkBytes: 1_000,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 4,
      planetScaleQueries: 2,
      networkMessages: 1,
      networkBytes: 1_400,
      observabilityBytes: 120,
    }),
    limitingFactor:
      'Single cryptographic token/session verification round-trip.',
  },
  {
    id: 'open-app-warm',
    operation: 'Open application (warm local-first launch)',
    workClass: 'cached',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 4,
      doRequests: 1,
      doActiveMs: 15,
      networkMessages: 2,
      networkBytes: 1_800,
    }),
    currentMeasured: u({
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
    limitingFactor:
      'Warm-boot refresh skip within 30m TTL eliminates /identity/refresh; remaining cost is WS reconnect + delta hash check.',
  },
  {
    id: 'create-space',
    operation: 'Create multiplayer space',
    workClass: 'necessary',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 5,
      planetScaleQueries: 2,
      planetScaleWrites: 1,
      networkMessages: 2,
      networkBytes: 1_600,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 7,
      doRequests: 1,
      doActiveMs: 25,
      doKvWrites: 2,
      planetScaleQueries: 4,
      planetScaleWrites: 3,
      networkMessages: 3,
      networkBytes: 2_800,
      observabilityBytes: 200,
    }),
    limitingFactor: 'Relational space record + room DO initialization.',
  },
  {
    id: 'join-space',
    operation: 'Join multiplayer space',
    workClass: 'necessary',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 4,
      doRequests: 1,
      doActiveMs: 20,
      planetScaleQueries: 2,
      planetScaleWrites: 1,
      networkMessages: 3,
      networkBytes: 2_000,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 6,
      doRequests: 1,
      doActiveMs: 30,
      doKvReads: 1,
      doKvWrites: 2,
      planetScaleQueries: 3,
      planetScaleWrites: 2,
      networkMessages: 4,
      networkBytes: 3_200,
      observabilityBytes: 180,
    }),
    limitingFactor: 'Authoritative membership check + room ticket issuance.',
  },
  {
    id: 'enter-matchmaking',
    operation: 'Enter matchmaking queue & pair',
    workClass: 'combined',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 6,
      doRequests: 1,
      doActiveMs: 30,
      planetScaleQueries: 4,
      planetScaleWrites: 2,
      networkMessages: 4,
      networkBytes: 2_400,
    }),
    currentMeasured: u({
      workerInvocations: 2,
      workerCpuMs: 12,
      doRequests: 2,
      doWebSocketMessages: 6,
      doActiveMs: 80,
      doKvReads: 1,
      doKvWrites: 2,
      planetScaleQueries: 9,
      planetScaleWrites: 4,
      networkMessages: 8,
      networkBytes: 7_200,
      observabilityBytes: 300,
    }),
    limitingFactor: 'Atomic relational pairing + initial match room seed.',
  },
  {
    id: 'establish-multiplayer-connection',
    operation: 'Establish multiplayer WebSocket connection',
    workClass: 'necessary',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 2,
      doRequests: 1,
      doActiveMs: 10,
      networkMessages: 2,
      networkBytes: 800,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 4,
      doRequests: 1,
      doWebSocketMessages: 2,
      doActiveMs: 20,
      doKvReads: 1,
      planetScaleQueries: 2,
      networkMessages: 3,
      networkBytes: 1_800,
      observabilityBytes: 120,
    }),
    limitingFactor: 'Signed room ticket verification + WebSocket upgrade.',
  },
  {
    id: 'submit-live-action',
    operation: 'Submit live multiplayer game action (DO-authoritative)',
    workClass: 'necessary',
    irreducibleFloor: u({
      doWebSocketMessages: 2,
      doActiveMs: 10,
      doKvWrites: 0.05,
      networkMessages: 2,
      networkBytes: 240,
    }),
    currentMeasured: u({
      doWebSocketMessages: 3,
      doActiveMs: 20,
      doKvReads: 0.05,
      doKvWrites: 0.05,
      networkMessages: 3,
      networkBytes: 420,
      observabilityBytes: 3,
    }),
    limitingFactor:
      'Coalesced 20-move DO SQLite batch commits amortize to 0.05 SQLite rows written per live move ($0.00000005/move) with 0 PlanetScale queries and HMAC move receipts.',
  },
  {
    id: 'validate-authoritative-action',
    operation: 'Validate authoritative game action',
    workClass: 'combined',
    irreducibleFloor: ZERO,
    currentMeasured: ZERO,
    limitingFactor:
      'Combined into submit-live-action inside the authoritative Room DO with zero extra network or DB calls.',
  },
  {
    id: 'sync-incremental-state',
    operation: 'Synchronize incremental state delta',
    workClass: 'combined',
    irreducibleFloor: u({
      doWebSocketMessages: 1,
      networkMessages: 1,
      networkBytes: 180,
    }),
    currentMeasured: u({
      doWebSocketMessages: 1,
      networkMessages: 1,
      networkBytes: 220,
    }),
    limitingFactor:
      'Single compact O(1) MatchMoveApplied delta frame fanned out over hibernatable WebSocket.',
  },
  {
    id: 'persist-acknowledged-state',
    operation: 'Persist acknowledged live game state',
    workClass: 'combined',
    irreducibleFloor: u({ doKvWrites: 0.05 }),
    currentMeasured: u({ doKvWrites: 0.05 }),
    limitingFactor:
      'RAM-buffered coalesced batch rows flush 20 live moves per single SQLite row (2 writes per 40-move game) with immediate flush on terminal event, disconnect, or 25s idle alarm.',
  },
  {
    id: 'complete-game',
    operation: 'Complete game & persist durable history',
    workClass: 'deferred',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 6,
      doRequests: 1,
      doActiveMs: 20,
      planetScaleQueries: 3,
      planetScaleWrites: 2,
      networkMessages: 2,
      networkBytes: 2_400,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 10,
      doRequests: 1,
      doActiveMs: 40,
      doKvReads: 1,
      planetScaleQueries: 6,
      planetScaleWrites: 4,
      networkMessages: 3,
      networkBytes: 3_600,
      observabilityBytes: 180,
    }),
    limitingFactor:
      'Constant-order O(1) Postgres flush of authoritative terminal game record + full PGN.',
  },
  {
    id: 'update-competitive-ratings',
    operation: 'Update competitive Glicko-2 ratings',
    workClass: 'combined',
    irreducibleFloor: u({
      planetScaleQueries: 2,
      planetScaleWrites: 2,
    }),
    currentMeasured: u({
      planetScaleQueries: 3,
      planetScaleWrites: 2,
    }),
    limitingFactor:
      'Executed once inside the game-completion transaction (never per move).',
  },
  {
    id: 'recover-after-disconnect',
    operation: 'Recover after disconnection (incremental catch-up)',
    workClass: 'necessary',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 3,
      doRequests: 1,
      doWebSocketMessages: 2,
      doActiveMs: 20,
      doKvReads: 1,
      networkMessages: 3,
      networkBytes: 1_200,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 5,
      doRequests: 1,
      doWebSocketMessages: 4,
      doActiveMs: 30,
      doKvReads: 1,
      planetScaleQueries: 2,
      planetScaleWrites: 1,
      networkMessages: 5,
      networkBytes: 2_800,
      observabilityBytes: 160,
    }),
    limitingFactor: 'Incremental delta load from last committed sequence.',
  },
  {
    id: 'retrieve-durable-history',
    operation: 'Retrieve durable game history',
    workClass: 'local',
    irreducibleFloor: ZERO,
    currentMeasured: ZERO,
    limitingFactor:
      'Served from local SQLite cache after initial sync; zero marginal server cost on repeat views.',
  },
  {
    id: 'manage-billing-entitlements',
    operation: 'Verify billing & subscription entitlements',
    workClass: 'cached',
    irreducibleFloor: u({
      workerInvocations: 1,
      workerCpuMs: 2,
      planetScaleQueries: 1,
      networkMessages: 1,
      networkBytes: 600,
    }),
    currentMeasured: u({
      workerInvocations: 1,
      workerCpuMs: 4,
      planetScaleQueries: 1,
      networkMessages: 1,
      networkBytes: 1_200,
      observabilityBytes: 80,
    }),
    limitingFactor:
      'Single cached entitlement summary check with hash short-circuit.',
  },
];

export type CostFloorSummary = {
  readonly operationCount: number;
  readonly totalFloorUsd: number;
  readonly totalCurrentUsd: number;
  readonly remainingAvoidableGapUsd: number;
};

export function summarizeCostFloorGap(): CostFloorSummary {
  let totalFloorUsd = 0;
  let totalCurrentUsd = 0;
  for (const op of OPERATION_COST_FLOORS) {
    totalFloorUsd += estimateVariableUnitCost(
      op.irreducibleFloor
    ).totalVariableUsd;
    totalCurrentUsd += estimateVariableUnitCost(
      op.currentMeasured
    ).totalVariableUsd;
  }
  return {
    operationCount: OPERATION_COST_FLOORS.length,
    totalFloorUsd,
    totalCurrentUsd,
    remainingAvoidableGapUsd: Math.max(0, totalCurrentUsd - totalFloorUsd),
  };
}
