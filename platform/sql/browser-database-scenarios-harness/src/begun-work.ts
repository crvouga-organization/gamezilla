import type { OnTheWay } from '@platform/browser-model-harness/messages';

type Message = Readonly<Record<string, unknown>>;

function isMessage(value: unknown): value is Message {
  return typeof value === 'object' && value !== null;
}

function partOf(value: unknown, name: string): unknown {
  return isMessage(value) ? value[name] : undefined;
}

const sqlOf = (statement: unknown): string => String(partOf(statement, 'sql'));

function statementsOf(data: unknown): readonly unknown[] {
  const args = partOf(data, 'args');
  const statements = partOf(args, 'statements');
  return Array.isArray(statements) ? statements : [args];
}

function workSavedBy(statement: unknown): number | null {
  const isSave = sqlOf(statement).startsWith('INSERT INTO work ');
  const values = partOf(statement, 'values');
  const work: unknown = isSave && Array.isArray(values) ? values[0] : null;
  return typeof work === 'number' ? work : null;
}

const DECISIONS: ReadonlySet<unknown> = new Set(['beginTx', 'commitTx']);
const DECIDING_SQL: ReadonlySet<string> = new Set(['BEGIN', 'COMMIT']);

export function decidesAboutChange(data: unknown): boolean {
  return (
    DECISIONS.has(partOf(data, 'op')) ||
    DECIDING_SQL.has(sqlOf(partOf(data, 'args')))
  );
}

export function noticingWork(
  begun: Set<number>,
  onTheWay: OnTheWay = (data) => [data]
): OnTheWay {
  let uncommitted: Set<number> | null = null;
  const note = (statement: unknown): void => {
    const sql = sqlOf(statement);
    const work = workSavedBy(statement);
    if (work !== null) (uncommitted ?? begun).add(work);
    if (sql === 'COMMIT')
      for (const saved of uncommitted ?? []) begun.add(saved);
    if (sql === 'COMMIT' || sql === 'ROLLBACK') uncommitted = null;
    if (sql.startsWith('BEGIN')) uncommitted = new Set();
  };
  return (data) => {
    if (partOf(data, 'op') === 'open') uncommitted = null;
    for (const statement of statementsOf(data)) note(statement);
    return onTheWay(data);
  };
}

export function loseFirstTransactionReply() {
  let replies = 0;
  const deliver: OnTheWay = (message) => {
    if (typeof partOf(partOf(message, 'result'), 'txId') === 'string') {
      replies += 1;
      if (replies === 1) return [];
    }
    return [message];
  };
  return {
    tampering: { toTab: deliver, betweenTabs: deliver },
    replies: () => replies,
  };
}
