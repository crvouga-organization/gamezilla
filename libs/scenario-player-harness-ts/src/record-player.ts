import { test } from 'bun:test';
import {
  currentCatalog,
  writeCatalog,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { playerRequest } from './player-process';

const TIMEOUT_MS = 120_000;

test(
  'records what the targets of one group cover',
  async () => {
    const name = await playerRequest();
    if (typeof name !== 'string') throw new Error('name a scenario group');
    writeCatalog(await currentCatalog(scenarioGroup(name)));
  },
  TIMEOUT_MS
);
