// @io-wall-ok clock process
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';

function runPerf(): void {
  const before = process.memoryUsage();
  process.stdout.write(
    `before: ${before.heapUsed} bytes / ${before.heapTotal} bytes\n`
  );
  const start = process.hrtime();
  const queries: Sql<unknown>[] = [];
  let sink = 0;
  for (let i = 0; i < 1_000_000; i++) {
    const rawQuery = sql`there`;
    const subQuery = sql`something ${'goes'} here and ${rawQuery}`;
    const query = sql`this is ${'the'} query: ${i}, ${subQuery}`;
    queries.push(query);

    sink += query.sql.length + query.text.length + query.values.length;
  }
  if (sink < 0) process.stdout.write(`${sink}\n`);
  const end = process.hrtime(start);
  const after = process.memoryUsage();
  process.stdout.write(
    `after: ${after.heapUsed} bytes / ${after.heapTotal} bytes\n`
  );
  process.stdout.write(
    `difference: ${after.heapUsed - before.heapUsed} bytes\n`
  );
  process.stdout.write(`time: ${end[0]}s ${~~(end[1] / 1000000)}ms\n`);
}

runPerf();
