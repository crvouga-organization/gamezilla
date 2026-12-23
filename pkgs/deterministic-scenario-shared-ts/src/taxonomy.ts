export const DOMAINS = [
  'gameplay',
  'multiplayer',
  'matchmaking',
  'spaces',
  'realtime',
  'auth',
  'persistence',
  'ui',
  'recovery',
  'resources',
  'test-infrastructure',
] as const;
export type Domain = (typeof DOMAINS)[number];

export const MECHANISMS = [
  'property-based',
  'model-based',
  'invariant',
  'fault-injection',
  'concurrency',
  'metamorphic',
  'differential',
  'cross-fidelity',
] as const;
export type Mechanism = (typeof MECHANISMS)[number];

export const FIDELITIES = ['in-process', 'localhost'] as const;
export type Fidelity = (typeof FIDELITIES)[number];

export function fidelityNamed(name: string): Fidelity {
  const fidelity = FIDELITIES.find((known) => known === name);
  if (fidelity === undefined)
    throw new Error(`a fidelity is one of ${FIDELITIES.join(', ')}`);
  return fidelity;
}

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const GUARANTEES = [
  'safety',
  'transaction',
  'quiescent',
  'eventual',
  'liveness',
  'recovery',
  'resource',
] as const;
export type Guarantee = (typeof GUARANTEES)[number];

export const FAULT_LEVELS = ['none', 'ordinary', 'harsh', 'extreme'] as const;
export type FaultLevel = (typeof FAULT_LEVELS)[number];

export const FAULTS = [
  'latency',
  'partition',
  'disconnect',
  'message-loss',
  'message-duplication',
  'message-reordering',
  'stale-response',
  'timeout',
  'failed-request',
  'delayed-acknowledgement',
  'persistence-failure',
  'transaction-failure',
  'partial-completion',
  'process-restart',
  'memory-loss',
  'session-expiry',
  'clock-skew',
  'retry',
  'resource-exhaustion',
  'lifecycle-race',
] as const;
export type FaultKind = (typeof FAULTS)[number];
