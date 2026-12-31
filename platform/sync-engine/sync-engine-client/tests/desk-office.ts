import type { Topic } from '@platform/pubsub-shared/topic';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type {
  MutationBatchResponse,
  MutationRequestItem,
  PushMessage,
  QueryRequestItem,
  QueryResponse,
  QueryRow,
} from '@platform/sync-engine-shared/v2';
import {
  closeCards,
  closeNotes,
  isListName,
  LISTS,
  type ListName,
  MINE,
  saveNote,
  TABLES,
  type Table,
} from './desk-lists';

function rowOf(id: string, body: string, at: string): QueryRow {
  return { id, body, created_at: at, updated_at: at, deleted_at: null };
}

export function createOffice(now: () => string) {
  const rows = new Map<Table, Map<unknown, QueryRow>>(
    TABLES.map((table) => [table, new Map()])
  );
  const numbers = new Map<Topic, number>();
  let writes = 0;
  const numberOf = (topic: Topic): string => String(numbers.get(topic) ?? 0);
  const put = (name: ListName, id: string, body: string): QueryRow => {
    const row = rowOf(id, body, now());
    writes += 1;
    rows.get(LISTS[name].table)?.set(id, row);
    return row;
  };
  return {
    numberOf,
    writeUnannounced: put,
    write(name: ListName, id: string, body: string): PushMessage {
      const { table, topic } = LISTS[name];
      const row = put(name, id, body);
      numbers.set(topic, (numbers.get(topic) ?? 0) + 1);
      return {
        pushSeq: numberOf(topic),
        checkpoint: String(writes),
        tables: [table],
        rows: { [table]: [row] },
      };
    },
    idsOf: (name: ListName, body: string): readonly string[] =>
      [...(rows.get(LISTS[name].table)?.values() ?? [])]
        .filter((row) => row['body'] === body)
        .map((row) => String(row['id'])),
    answer({ name, lastHash }: QueryRequestItem): QueryResponse {
      if (!isListName(name)) return { status: 'denied' };
      const { table, only } = LISTS[name];
      const held = [...(rows.get(table)?.values() ?? [])].filter(
        (row) => only === undefined || row['id'] === only
      );
      const tables = { [table]: held };
      const hash = hashQueryTables(tables);
      if (lastHash === hash) return { status: 'not_modified' };
      return { status: 'ok', checkpoint: String(writes), hash, tables };
    },
  };
}

type Office = ReturnType<typeof createOffice>;
type Echo = { readonly topic: Topic; readonly message: PushMessage };

function createGate() {
  let open: Promise<void> = Promise.resolve();
  return {
    pass: () => open,
    hold(): () => void {
      const held = Promise.withResolvers<void>();
      open = held.promise;
      return held.resolve;
    },
  };
}

const CLOSES: Readonly<Record<string, ListName>> = {
  [closeNotes.name]: 'notes',
  [closeCards.name]: 'cards',
};

function writtenBy(
  { name, id }: MutationRequestItem,
  office: Office
): readonly Echo[] {
  const closed = CLOSES[name];
  if (closed !== undefined)
    return office.idsOf(closed, 'open').map((open) => ({
      topic: LISTS[closed].topic,
      message: office.write(closed, open, 'closed'),
    }));
  const [row, body] =
    name === saveNote.name ? ['mine', 'mine'] : [id, 'from a colleague'];
  return [{ topic: MINE, message: office.write('notes', row, body) }];
}

export function createServer(office: Office) {
  const asked: (readonly string[])[] = [];
  const echoes: Echo[] = [];
  const answers = createGate();
  const saves = createGate();
  let refuses = false;
  return {
    refuseSaves: () => {
      refuses = true;
    },
    asked,
    echoes,
    holdAnswers: answers.hold,
    holdSaves: saves.hold,
    async postQueries(
      requests: readonly QueryRequestItem[]
    ): Promise<readonly QueryResponse[]> {
      asked.push(requests.map(({ name }) => name).toSorted());
      const found = requests.map((request) => office.answer(request));
      await answers.pass();
      return found;
    },
    async postMutations(
      sent: readonly MutationRequestItem[]
    ): Promise<MutationBatchResponse> {
      const written = refuses
        ? []
        : sent.flatMap((item) => writtenBy(item, office));
      echoes.push(...written);
      const topics = refuses
        ? []
        : [MINE, ...written.map(({ topic }) => topic)];
      const topicPushSeqs = Object.fromEntries(
        topics.map((topic) => [topic, office.numberOf(topic)])
      );
      await saves.pass();
      return {
        ok: true,
        serverTimeMs: 0,
        ackSeq: sent.at(-1)?.seq ?? 0,
        verdicts: sent.map(({ id: mutationId }) =>
          refuses
            ? {
                mutationId,
                status: 'rejected' as const,
                code: 'REFUSED',
                message: 'Not today.',
              }
            : { mutationId, status: 'applied' as const }
        ),
        topicPushSeqs,
      };
    },
  };
}
