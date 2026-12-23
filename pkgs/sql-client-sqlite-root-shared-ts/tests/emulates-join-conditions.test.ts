import { Database as RealSqlite } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { Database as SimulatedSqlite } from 'emulates/sqlite';

type Opened = {
  exec(sql: string): unknown;
  prepare(sql: string): { all(): unknown[] };
};

const CONDITIONS = [
  'member.space = space.id',
  "member.space = space.id AND member.person = 'b'",
  'member.space = space.id AND member.person = space.host',
  "member.space = space.id AND space.host = 'a'",
  'member.space = space.id AND member.rank > 3',
  'member.space = space.id AND member.person IS NOT NULL',
  "member.space = space.id AND (member.person = 'a' OR member.person = 'c')",
  "member.id = space.number AND member.person = 'b'",
];

const INDEXES = [
  'CREATE INDEX by_host ON space (host)',
  'CREATE INDEX by_space ON member (space)',
  'CREATE INDEX by_space_and_person ON member (space, person)',
];

function stored(index: string, members: number): string {
  const spaces = Array.from(
    { length: 5 },
    (_, at) => `('s${at}', '${'abc'.charAt(at % 3)}', ${at * 2})`
  );
  const people = Array.from(
    { length: members },
    (_, at) =>
      `(${at}, 's${at % 4}', '${'abcd'.charAt((at * 3) % 4)}', ${at % 9})`
  );
  return `
    CREATE TABLE space (id TEXT, host TEXT, number INTEGER);
    CREATE TABLE member (id INTEGER PRIMARY KEY, space TEXT, person TEXT, rank INTEGER);
    ${index};
    INSERT INTO space VALUES ${spaces.join(', ')};
    INSERT INTO member VALUES ${people.join(', ')};`;
}

function answers(database: Opened, setup: string): readonly unknown[] {
  database.exec(setup);
  return CONDITIONS.flatMap((condition) =>
    ['JOIN', 'LEFT JOIN'].map((join) => ({
      join,
      condition,
      rows: database
        .prepare(
          `SELECT space.id AS space, member.id AS member FROM space ${join} member ON ${condition} ORDER BY 1, 2`
        )
        .all(),
    }))
  );
}

const CASES = INDEXES.flatMap((index) =>
  [3, 15, 16, 40].map((members) => ({ index, members }))
);

test.each(CASES)(
  'every part of a join condition counts, as in real SQLite: $members members, $index',
  ({ index, members }) => {
    const setup = stored(index, members);
    expect(answers(new SimulatedSqlite(), setup)).toEqual([
      ...answers(new RealSqlite(':memory:'), setup),
    ]);
  }
);
