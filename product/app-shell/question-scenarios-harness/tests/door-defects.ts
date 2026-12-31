import { assert } from '@platform/assert-shared/singleton';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';
import type { Parts } from '@product/product-server-harness/stage';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import { withTampering } from '@product/product-server-harness/tampered-connection';
import { planted } from './question-defects';

const TAKES_TROUBLE_FOR_NOBODY: Parts = {
  ...PRODUCTION_PARTS,
  connection: (client) => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    run: (query) => client.run(query),
    transaction: (work, mode) => client.transaction(work, mode),
    query: async (query) => {
      try {
        return await client.query(query);
      } catch (error) {
        if (!query.strings.join('').includes('idp_sessions')) throw error;
        return [];
      }
    },
  }),
};

const someText = (value: unknown): string => {
  assert.nonEmptyString(value, 'the statement names a ticket');
  return String(value);
};

export const DOOR_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'taking a sign-in that cannot be read for nobody',
    breaks: 'questions.answers-are-current',
    parts: TAKES_TROUBLE_FOR_NOBODY,
    among: ['knocks', 'nextQuestionTakesTooLong'],
  }),
  planted({
    name: 'forgetting that a ticket was used',
    breaks: 'questions.doors-keep-their-word',
    parts: withTampering({
      on: 'INSERT INTO auth_consumed_room_tickets',
      instead: <T>([ticket]: readonly unknown[]) =>
        sql<T>`SELECT ${someText(ticket)} AS id`,
    }),
    among: ['knocks'],
  }),
  planted({
    name: 'telling everybody the news of every space',
    breaks: 'questions.doors-keep-their-word',
    parts: withTampering({
      on: 'SELECT s.id, s.updated_at AS changed_at FROM spaces AS s',
      instead: <T>() => sql<T>`SELECT id, updated_at AS changed_at FROM spaces`,
    }),
    among: ['knocks'],
  }),
];
