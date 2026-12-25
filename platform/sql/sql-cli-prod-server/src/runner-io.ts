#!/usr/bin/env bun
// @io-wall-ok process clock
import { answerSealedRequest } from '@platform/sql-cli-prod-shared/runner';
import { openReadOnlySession } from './postgres-session';
import { writeSealedResult } from './result-file-io';
import { readRunnerEnv } from './runner-env-io';

async function main(output: string | undefined): Promise<number> {
  if (output === undefined) {
    process.stderr.write('usage: runner-io.ts <result-directory>\n');
    return 2;
  }
  const env = readRunnerEnv();
  const outcome = await answerSealedRequest({
    webCrypto: globalThis.crypto,
    runnerPrivateKey: env.runnerPrivateKey,
    sealedRequest: env.sealedRequest,
    openSession: () => openReadOnlySession(env.databaseUrl),
    now: () => Math.round(performance.now()),
  });
  if (outcome.kind === 'unopenable') {
    process.stderr.write(
      'prod-sql: the request could not be opened with the runner key. Send it with bun prod:sql from a current checkout of main.\n'
    );
    return 1;
  }
  await writeSealedResult(output, outcome.sealed);
  if (outcome.refused !== null) {
    process.stderr.write(
      `::error title=prod-sql refused::${outcome.refused}\n`
    );
    return 1;
  }
  process.stdout.write(
    `prod-sql: sealed ${outcome.ok ? 'result' : 'error'} for the requester\n`
  );
  return 0;
}

process.exitCode = await main(process.argv[2]);
