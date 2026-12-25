import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

export type ObservatoryPorts = {
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly presenceChanged: () => Promise<void>;
};

export function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}
