import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { ExecutionLimits } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';

const STALL_MS: Readonly<Record<Fidelity, number>> = {
  'in-process': 120_000,
  localhost: 480_000,
};

export type LimitsAt = (fidelity: Fidelity) => ExecutionLimits | null;

export function limitsWith(timers: Timers): LimitsAt {
  return (fidelity) => ({ timers, stallMs: STALL_MS[fidelity] });
}
