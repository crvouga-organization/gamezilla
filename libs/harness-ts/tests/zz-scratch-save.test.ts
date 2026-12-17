import { test } from 'bun:test';
import { createHarness } from '@libs/harness-ts/create-harness';
import { APP_COMPOSITION } from '@libs/runtime-harness-ts/app-composition';
import { realTimeRuntime } from '@pkgs/harness-root-shared-ts/real-time-runtime';

const log: string[] = [];
let inFlight = 0;
let wave = 0;
let on = false;
function track(client: any) {
  for (const key of ['query', 'run'] as const) {
    const original = client[key].bind(client);
    client[key] = async (q: any) => {
      if (!on) return original(q);
      if (inFlight === 0) wave += 1;
      inFlight += 1;
      log.push(`${wave} ${q.sql.replace(/\s+/g, ' ').trim().slice(0, 150)}`);
      try {
        await Bun.sleep(3);
        return await original(q);
      } finally {
        inFlight -= 1;
      }
    };
  }
}

test('scratch: statements of one save', async () => {
  const session = await realTimeRuntime({ network: 'model' }).open(7);
  const harness = await createHarness(session, { composition: APP_COMPOSITION });
  await harness.spawnServer();
  const db: any = harness.serverSql.sqlClient;
  const transaction = db.transaction.bind(db);
  db.transaction = (fn: any, mode: any) => {
    if (on) log.push(`BEGIN ${mode ?? 'serializable'}`);
    return transaction(async (tx: any) => {
      track(tx);
      const out = await fn(tx);
      if (on) log.push('COMMIT');
      return out;
    }, mode);
  };
  track(db);
  const nodeApp: any = await harness.spawnServer();
  const device = '11111111-1111-4111-8111-111111111111';
  const headers = { 'content-type': 'application/json', 'x-anon-id': device, 'x-sync-protocol': '4' };
  const call = async (path: string, body: unknown) => {
    const res = await nodeApp.app?.fetch?.(new Request(`http://localhost/api${path}`, { method: 'POST', headers, body: JSON.stringify(body) }))
      ?? await nodeApp.fetch(new Request(`http://localhost/api${path}`, { method: 'POST', headers, body: JSON.stringify(body) }));
    return `${res.status} ${(await res.text()).slice(0, 300)}`;
  };
  console.log(await call('/identity/anon/ensure', {}));
  let seq = 0;
  const save = async (name: string, args: unknown) => {
    seq += 1;
    log.length = 0;
    wave = 0;
    on = true;
    const out = await call('/mutations', { mutations: [{ id: `00000000-0000-4000-8000-00000000000${seq}`, name, args: JSON.stringify(args), clientId: 'c', seq, createdAt: new Date(session.ports.clock.now()).toISOString(), originTraceparent: null }] });
    on = false;
    console.log(name, out, `\nwaves=${wave} statements=${log.length}\n${log.join('\n')}`);
  };
  await save('startSpace', { spaceId: '22222222-2222-4222-8222-222222222222' });
  await harness.dispose();
  await session.dispose();
}, 120000);
