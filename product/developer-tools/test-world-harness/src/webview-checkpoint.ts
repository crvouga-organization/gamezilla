import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { waitUntil } from '@platform/ui-testing-shared/wait';
import { TEST_LOCAL_SQL_GLOBAL } from '@product/app-root-shared/test-local-sql';
import type { ActorCheckpointPort } from './client-checkpoint';
import { isStringRecord } from './json-shapes';

type View = { evaluate(script: string): Promise<unknown> };
const HOOK = `globalThis[${JSON.stringify(TEST_LOCAL_SQL_GLOBAL)}]`;

export function webviewCheckpoint(
  view: View,
  openLink: (path: string) => Promise<void>
): ActorCheckpointPort {
  const ready = () =>
    waitUntil(() => view.evaluate(`Boolean(${HOOK})`), {
      now: wallClock.now,
      timers: wallTimers,
      timeoutMs: 20_000,
      description: 'the device database',
    });
  return {
    async capture() {
      await ready();
      const sql = await view.evaluate(`${HOOK}.dump()`);
      if (typeof sql !== 'string')
        throw new Error('Device SQL dump unavailable');
      const kv = await view.evaluate(`JSON.stringify({
        local: JSON.stringify(localStorage),
        session: JSON.stringify(sessionStorage),
        path: location.pathname + location.search
      })`);
      if (typeof kv !== 'string')
        throw new Error('Device storage dump unavailable');
      const storage: unknown = JSON.parse(kv);
      if (!isStringRecord(storage))
        throw new Error('Device storage dump is malformed');
      return {
        sql: new TextEncoder().encode(sql),
        kv: storage,
      };
    },
    async restore(checkpoint) {
      const path = checkpoint.kv['path'];
      if (path === undefined || !path.startsWith('/') || path.startsWith('//'))
        throw new Error('Device checkpoint lacks a local app path');
      const dump: unknown = JSON.parse(
        new TextDecoder().decode(checkpoint.sql)
      );
      const local: unknown = JSON.parse(checkpoint.kv['local'] ?? '');
      const session: unknown = JSON.parse(checkpoint.kv['session'] ?? '');
      if (!isStringRecord(local) || !isStringRecord(session))
        throw new Error('Device storage dump is malformed');
      await view.evaluate(`(() => {
        for (const [storage, entries] of [[localStorage, ${JSON.stringify(local)}], [sessionStorage, ${JSON.stringify(session)}]]) {
          storage.clear();
          for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
        }
      })()`);
      await openLink(path);
      await ready();
      await view.evaluate(
        `${HOOK}.restore(${JSON.stringify(dump)}).then(() => true)`
      );
      await openLink(path);
      await ready();
    },
  };
}
