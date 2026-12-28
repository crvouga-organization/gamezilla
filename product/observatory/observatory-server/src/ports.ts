import type { Clock } from '@platform/clock-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type ObservatoryPorts = {
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly presenceChanged: () => Promise<void>;
  readonly askForPlace: (accountId: string) => Promise<void>;
};

export function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}
