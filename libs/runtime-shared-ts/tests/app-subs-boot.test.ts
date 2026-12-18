import { describe, expect, test } from 'bun:test';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { noteGameSessionSeatsMutation } from '@libs/game-session-sub-shared-ts/game-session-seats';
import { performNotificationAction } from '@libs/notifications-shared-ts/perform-notification-action';
import { APP as FULL_APP } from '@libs/runtime-shared-ts/app-subs';
import {
  APP as BOOT_APP,
  GAME_SERVER_MUTATIONS_BEFORE_ACCEPT,
  SURFACED_MUTATION_NAMES,
  uploadCatalogueSource,
} from '@libs/runtime-shared-ts/app-subs-boot';

describe('app-subs-boot parity with app-subs', () => {
  test('declares the exact same subs, tables, domains, queries, sessionQueries, and topicMap', () => {
    expect(BOOT_APP.subNames).toEqual(FULL_APP.subNames);
    expect(BOOT_APP.tableNames).toEqual(FULL_APP.tableNames);
    expect(BOOT_APP.domains).toEqual(FULL_APP.domains);
    expect(BOOT_APP.sessionQueries).toEqual(FULL_APP.sessionQueries);
    expect(Object.keys(BOOT_APP.queries).sort()).toEqual(
      Object.keys(FULL_APP.queries).sort()
    );
    expect(Object.keys(BOOT_APP.topicMap).sort()).toEqual(
      Object.keys(FULL_APP.topicMap).sort()
    );
  });

  test('loads the exact same mutation registry lazily and matches surfaced mutation names', async () => {
    const [bootMutations, fullMutations] = await Promise.all([
      BOOT_APP.mutations(),
      FULL_APP.mutations(),
    ]);
    expect(Object.keys(bootMutations).sort()).toEqual(
      Object.keys(fullMutations).sort()
    );
    const expectedSurfaced = Object.values(fullMutations)
      .filter((m) => m.pendingUx === 'pending' || m.pendingUx === 'local')
      .map((m) => m.name)
      .sort();
    expect([...SURFACED_MUTATION_NAMES].sort()).toEqual(expectedSurfaced);
    expect(bootMutations[uploadCatalogueSource.name]).toBe(
      uploadCatalogueSource
    );
  });

  test('locks the saves that must load game servers before accept', () => {
    expect([...GAME_SERVER_MUTATIONS_BEFORE_ACCEPT].sort()).toEqual(
      [
        findOpponentMutation.name,
        noteGameSessionSeatsMutation.name,
        performNotificationAction.name,
      ].sort()
    );
  });
});
