import {
  type createFaultController,
  faultyClient,
} from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { ClientWrap } from './client-wrap';

export {
  createFaultController,
  type Fault,
  type FaultController,
} from '@platform/sql-client-shared/fault-injecting-sql-client';

export function faulty(
  hooks: ReturnType<typeof createFaultController>
): ClientWrap {
  return (inner) => faultyClient(inner, hooks);
}
