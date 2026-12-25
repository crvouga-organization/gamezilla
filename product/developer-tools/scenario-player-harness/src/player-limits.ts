import type { Timers } from '@platform/clock-shared/types';
import type { ExecutionLimits } from '@platform/deterministic-scenario-shared/target';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';

const STALL_MS: Readonly<Record<Fidelity, number>> = {
  'in-process': 120_000,
  localhost: 480_000,
};

export type LimitsAt = (fidelity: Fidelity) => ExecutionLimits | null;

export function limitsWith(timers: Timers): LimitsAt {
  return (fidelity) => ({ timers, stallMs: STALL_MS[fidelity] });
}
