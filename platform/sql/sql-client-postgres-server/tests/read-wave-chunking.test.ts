import { expect, test } from 'bun:test';
import {
  type ChunkableRead,
  chunkReadWave,
} from '@platform/sql-client-postgres-server/read-wave-chunking';
import { unsafe } from '@platform/sql-shared/sql';

const LANES = 4;
const MOST_READS = 16;
const LONGEST_STATEMENT = 9_000;
const LONG_ANSWER = 1_000;
const UNION = 300;
const JOIN = 150;

type Read = readonly [length: number, work: number];

const START_OF_THE_APP: readonly Read[] = [
  [71, 0],
  [345, 150],
  [59, 0],
  [108, 0],
  [420, 450],
  [1114, 1900],
  [247, 0],
  [618, 450],
  [1588, 1750],
  [2149, 2050],
  [159, 0],
  [1275, 1500],
  [1255, 1900],
  [1629, 2350],
  [1491, 1200],
  [492, 0],
  [1080, 1600],
  [250, 1000],
  [288, 1000],
  [2387, 2500],
  [642, 1900],
  [1572, 2050],
  [77, 1000],
  [76, 1000],
  [84, 0],
  [194, 1000],
  [850, 900],
  [5480, 1500],
  [4801, 1500],
  [774, 300],
  [1087, 750],
  [137, 1150],
  [197, 1300],
  [135, 1150],
  [1402, 2350],
  [256, 1000],
  [256, 1000],
  [256, 1000],
  [236, 0],
  [236, 0],
];

function readOf([length, work]: Read): ChunkableRead {
  const isLong = work % JOIN === LONG_ANSWER % JOIN;
  const searching = work - (isLong ? LONG_ANSWER : 0);
  const unions = Math.min(3, Math.floor(searching / UNION));
  const joins = (searching - unions * UNION) / JOIN;
  const start = 'union '.repeat(unions) + 'join '.repeat(joins);
  const end = isLong ? ` limit ${String(LONG_ANSWER)}` : '';
  const filling = 'x'.repeat(length - start.length - end.length);
  return { query: unsafe(start + filling + end) };
}

const lengthsOf = (chunks: readonly (readonly ChunkableRead[])[]): number[] =>
  chunks.map((chunk) =>
    chunk.reduce((sum, { query }) => sum + query.sql.length, 0)
  );

// regression: a-few-more-characters-cost-the-start-another-statement
test.each([0, 7, 40, 90])(
  'a start that fits into its lanes needs no further statement when one of its reads is %i characters longer',
  (more) => {
    for (const [longer] of START_OF_THE_APP.entries()) {
      const wave = START_OF_THE_APP.map(([length, work], index) =>
        readOf([index === longer ? length + more : length, work])
      );
      const chunks = chunkReadWave(wave, LANES, MOST_READS);
      expect(chunks).toHaveLength(LANES);
      expect(Math.max(...lengthsOf(chunks))).toBeLessThanOrEqual(
        LONGEST_STATEMENT
      );
      expect(new Set(chunks.flat())).toEqual(new Set(wave));
    }
  }
);
