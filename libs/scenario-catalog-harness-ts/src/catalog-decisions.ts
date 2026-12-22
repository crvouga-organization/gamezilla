// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG_HOME, REPOSITORY } from './catalog-files';
import type { Retirement } from './coverage-ratchet';
import { readRetirements } from './coverage-ratchet';
import type { Participation } from './participation';
import { readParticipation } from './participation';

export const RETIREMENTS_FILE = `${CATALOG_HOME}/retired.json`;
export const PARTICIPATION_FILE = `${CATALOG_HOME}/participation.json`;

function decided(path: string): unknown {
  return JSON.parse(readFileSync(join(REPOSITORY, path), 'utf8'));
}

export function committedRetirements(): readonly Retirement[] {
  return readRetirements(decided(RETIREMENTS_FILE));
}

export function committedParticipation(): Participation {
  return readParticipation(decided(PARTICIPATION_FILE));
}
