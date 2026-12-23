import { expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createMutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { appendNote } from '@pkgs/sync-engine-harness-ts/mutations';
import { NOTES_ALL_TOPIC } from '@pkgs/sync-engine-harness-ts/topics';
import type {
  MutationBatchRequest,
  MutationBatchResponse,
} from '@pkgs/sync-engine-shared-ts/v2';
import { pushHost } from './push-delivery-fixture';

const noteSaying = (body: string, at: number) => ({
  id: 'note',
  owner_id: 'alice',
  title: '',
  body,
  folder_id: null,
  space_id: null,
  created_at: new Date(0).toISOString(),
  updated_at: new Date(at).toISOString(),
  deleted_at: null,
});

const push = (pushSeq: string, body: string) => ({
  pushSeq,
  checkpoint: `${pushSeq}0`,
  tables: ['notes'],
  rows: { notes: [noteSaying(body, Number(pushSeq))] },
});

type Phone = Awaited<ReturnType<typeof pushHost>>;

function clientOn(host: Phone) {
  return createMutationClient({
    db: host.engine.db,
    registry: { [appendNote.name]: appendNote },
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'phone',
      isAnon: false,
      now: () => new Date(host.time.clock.now()),
      createId: () => '00000000-0000-4000-8000-000000000001',
    },
    ids: { clientId: 'phone' },
    connectivity: { isOnline: () => true },
    createId: () => '00000000-0000-4000-8000-000000000001',
    onQueued: () => host.engine.wakeUploads(),
  });
}

type RepeatAnswer = Pick<MutationBatchResponse, 'repeated' | 'topicPushSeqs'>;

async function phoneWhoseFirstAnswerIsLost(repeatAnswer: RepeatAnswer) {
  let uploads = 0;
  const host = await pushHost({
    mutationRegistry: { [appendNote.name]: appendNote },
    postMutations: async (mutations: MutationBatchRequest['mutations']) => {
      uploads += 1;
      if (uploads === 1) throw new Error('the answer was lost');
      return {
        ok: true,
        serverTimeMs: 0,
        verdicts: mutations.map(({ id }) => ({
          mutationId: id,
          status: 'applied' as const,
        })),
        ackSeq: 1,
        ...repeatAnswer,
      };
    },
  });
  const client = clientOn(host);
  const pass = async (turns = 6000) => {
    for (let turn = 0; turn < turns; turn += 1) {
      await Promise.resolve();
      if (turn % 20 === 0) host.time.clock.advance(20);
    }
  };
  const shown = async () => {
    const [note] = await host.db.query(
      sql<{ body: string }>`SELECT body FROM notes WHERE id = ${'note'}`
    );
    return note?.body;
  };
  const waiting = async () => {
    const rows = await host.db.query(
      sql<{ id: string }>`
        SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL`
    );
    return rows.length;
  };
  return {
    host,
    pass,
    shown,
    waiting,
    uploads: () => uploads,
    write: (piece: string) => client.mutate(appendNote, { id: 'note', piece }),
    receive: (message: unknown) => {
      const listener = host.listeners.get(NOTES_ALL_TOPIC);
      if (listener === undefined) throw new Error('notes are not subscribed');
      listener(message);
    },
  };
}

test.each<[string, RepeatAnswer]>([
  ['on its own', { repeated: true }],
  ['by a server that does not mark repeats', {}],
  [
    'together with a newer save elsewhere',
    { repeated: true, topicPushSeqs: { 'user:elsewhere': '7' } },
  ],
])(
  'older news does not undo a save that was sent again %s',
  async (_how, repeatAnswer) => {
    const phone = await phoneWhoseFirstAnswerIsLost(repeatAnswer);
    const { host } = phone;
    try {
      const answer = host.holdAnswers();
      await phone.write('mine');
      await phone.pass();
      expect([phone.uploads(), await phone.waiting()]).toEqual([2, 0]);
      expect(await phone.shown()).toBe('mine');

      host.setSnapshot({
        status: 'ok',
        checkpoint: '40',
        hash: 'both',
        tables: { notes: [noteSaying('theirs, mine', 3)], folders: [] },
      });
      phone.receive(push('2', 'theirs'));
      await phone.pass();
      expect(await phone.shown()).toBe('mine');

      answer();
      await phone.pass();
      expect(await phone.shown()).toBe('theirs, mine');
    } finally {
      await host.engine.disconnect();
      host.raw.close();
    }
  }
);
