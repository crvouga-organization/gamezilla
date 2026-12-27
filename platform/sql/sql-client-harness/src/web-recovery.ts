import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Awaitable } from '@platform/test-runtime-shared/awaitable';
import { connectTab, killTab, ownerTabId } from './ownership';
import { readToyRow, readToyRows } from './toy-kv';
import type { SqlClientWebSurface, SqlWebTab } from './types';
import { HARNESS_DB_NAME, requireBroker } from './types';

const OWNER =
  'Once space is available, a surviving tab takes over or a lone tab reconnects. The owner can save and read again.';
const ROWS =
  'The next owner reads exactly the latest saved values. Only an OPFS corruption reset or a schema epoch change discards earlier writes.';

async function takeOver(
  surface: SqlClientWebSurface
): Promise<SqlWebTab | string> {
  const { board, tabIds } = surface;
  const previous = ownerTabId(board);
  if (
    previous === null &&
    requireBroker(board).getSlot(HARNESS_DB_NAME)?.portIds.size
  )
    return 'connected tabs were left without an owner';
  const peer = tabIds.find((id) => id !== previous);
  if (peer !== undefined && (await connectTab(board, peer)) === null)
    return `${peer} cannot connect after space is available`;
  if (previous !== null) {
    await killTab(board, previous);
    if (peer === undefined) await connectTab(board, previous);
  }
  return electedOwner(surface, previous);
}

function electedOwner(
  { board, tabIds }: SqlClientWebSurface,
  previous: string | null
): SqlWebTab | string {
  const slot = requireBroker(board).getSlot(HARNESS_DB_NAME);
  const open = [...board.tabs.values()].filter((tab) => tab.open);
  const [owner] = open;
  if (
    open.length !== 1 ||
    !owner ||
    slot?.ownerPortId !== owner.id ||
    !slot.portIds.has(owner.id) ||
    (tabIds.length > 1 && owner.id === previous)
  )
    return `previous owner ${previous}, elected ${slot?.ownerPortId}, open ${open.map(({ id }) => id).join(', ')}`;
  return owner;
}

async function compareRows(
  owner: SqlWebTab,
  expected: ReadonlyMap<string, string>
): Promise<string | null> {
  const rows = await readToyRows(owner.runtime.getClient());
  for (const key of new Set([...expected.keys(), ...rows.keys()])) {
    if (rows.get(key) !== expected.get(key))
      return `${owner.id} read ${key}=${JSON.stringify(rows.get(key))}, expected ${JSON.stringify(expected.get(key))}`;
  }
  return null;
}

export async function recoverCache(
  surface: SqlClientWebSurface,
  save: (tabId: string, key: string, value: string) => Awaitable<void>
) {
  const first = await takeOver(surface);
  if (typeof first === 'string') return { ownerIssue: first, rowIssue: null };

  const expected = new Map(surface.board.expected);
  const rowIssue = await compareRows(first, expected);
  let key = 'recovery';
  for (let i = 0; i < expected.size; i++) {
    if (!expected.has(key)) break;
    key += '-';
  }
  await save(first.id, key, first.id);
  if ((await readToyRow(first.runtime.getClient(), key)) !== first.id)
    return { ownerIssue: `${first.id} cannot read its new save`, rowIssue };

  expected.set(key, first.id);
  const second = await takeOver(surface);
  if (typeof second === 'string') return { ownerIssue: second, rowIssue };
  return {
    ownerIssue: null,
    rowIssue: rowIssue ?? (await compareRows(second, expected)),
  };
}

const SETTLED = {
  domain: 'persistence',
  timing: 'settled',
  severity: 'critical',
  basis: 'platform/sql/sql-client-harness/tests/sql-client-web.test.ts',
  needs: [],
  trust: 'proven',
} as const;

export const WEB_RECOVERY: readonly SystemInvariant<SqlClientWebSurface>[] = [
  {
    ...SETTLED,
    id: 'sql-client.owner-recovers',
    contract: OWNER,
    guarantee: 'recovery',
    scope: 'the elected owner after capacity returns and after each takeover',
    evidence: 'the previous owner, elected port, open tabs and a new save',
    check: ({ surface: { recovery } }) => {
      if (!recovery) throw new BrokenContract(OWNER, 'no takeover attempted');
      if (recovery.ownerIssue !== null)
        throw new BrokenContract(OWNER, recovery.ownerIssue);
    },
  },
  {
    ...SETTLED,
    id: 'sql-client.writes-survive-failover',
    contract: ROWS,
    guarantee: 'quiescent',
    scope: 'all saved keys at recovery and after another owner change',
    evidence: 'the owner, key, expected value and value after reopening',
    check: ({ surface: { board, recovery } }) => {
      if (board.readableWipes > 0)
        throw new BrokenContract(ROWS, 'a readable store was wiped');
      if (recovery?.rowIssue) throw new BrokenContract(ROWS, recovery.rowIssue);
    },
  },
];
