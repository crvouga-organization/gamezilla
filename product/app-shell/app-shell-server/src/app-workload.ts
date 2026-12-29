import type { RoomServicePort } from '@platform/room-shared/room-service';
import {
  assertRunnersMatchContracts,
  type ExternalReads,
  resultRunnerRegistry,
} from '@platform/sync-engine-results-shared/result-runner';
import {
  extractWorkload,
  type WorkloadRunners,
} from '@platform/sync-engine-shared/extract-workload';
import { flattenSubs } from '@product/app-module-shared/flatten';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { appSubServers } from './app-sub-servers';
import type { AppSubServerDeps } from './app-sub-servers-core';

function unavailable(): never {
  throw new Error('External service called during SQL workload extraction');
}

const rooms: RoomServicePort = {
  read: unavailable,
  hasAuthority: unavailable,
  setAvailability: unavailable,
  send: unavailable,
  disconnect: unavailable,
  sendAndDisconnect: unavailable,
  eraseIdentity: unavailable,
};

const external: ExternalReads = {
  read: unavailable,
  invalidate: unavailable,
};

const push: AppSubServerDeps['push'] = {
  moderation: unavailable,
  sender: { serverKey: () => Promise.resolve('workload'), send: unavailable },
};

function appWorkloadRunners(): WorkloadRunners {
  const servers = flattenSubs(
    appSubServers({ rooms, billing: null, push }),
    'appWorkload'
  );
  const runners = resultRunnerRegistry(
    servers.flatMap((server) => server.queryRunners ?? [])
  );
  assertRunnersMatchContracts(APP_QUERIES, runners);
  return Object.fromEntries(
    Object.entries(runners).map<[string, WorkloadRunners[string]]>(
      ([name, runner]) => {
        if (runner.run !== undefined) return [name, runner];
        return [
          name,
          {
            run: (ctx, params) => runner.compose({ ...ctx, external }, params),
            allowNoStatements: name === 'puzzleCatalogueSource',
          },
        ];
      }
    )
  );
}

export function extractAppWorkload() {
  return extractWorkload(APP_QUERIES, undefined, appWorkloadRunners());
}
