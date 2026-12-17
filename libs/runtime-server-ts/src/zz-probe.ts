import { APP_QUERIES } from '@libs/runtime-shared-ts/app-queries';
import { flattenSubs } from '@libs/sub-shared-ts/flatten';
import { resultRunnerRegistry } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import { readFileSync } from 'node:fs';
import { appSubServers } from './app-sub-servers';
const x = () => { throw new Error('x'); };
const runners = resultRunnerRegistry(
  flattenSubs(appSubServers({ rooms: { read: x, setAvailability: x, send: x, disconnect: x, eraseIdentity: x }, billing: null }), 'appWorkload')
    .flatMap((s) => s.queryRunners ?? [])
);
for (const name of JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as string[]) {
  const def = (APP_QUERIES as Record<string, unknown>)[name] as object | undefined;
  const r = runners[name];
  console.log(name, def === undefined ? 'MISSING' : r === undefined ? 'sql' : r.compose ? 'compose' : (r as { singleStatement?: boolean }).singleStatement ? 'single' : 'TRANSACTIONAL');
}
