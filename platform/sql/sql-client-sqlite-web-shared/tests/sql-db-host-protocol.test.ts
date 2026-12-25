import { expect, test } from 'bun:test';
import {
  sqlDbHostSharedWorkerName,
  sqlDbHostSharedWorkerUrl,
} from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';

test('the broker script changes its address only together with its name', () => {
  expect(sqlDbHostSharedWorkerUrl(1)).toBe(
    '/sql-workers/db-host-shared-worker.js'
  );
  expect(sqlDbHostSharedWorkerName(2)).not.toBe(sqlDbHostSharedWorkerName(1));
  expect(sqlDbHostSharedWorkerUrl(2)).not.toBe(sqlDbHostSharedWorkerUrl(1));
});
