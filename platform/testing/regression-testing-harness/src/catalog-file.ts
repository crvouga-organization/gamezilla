// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CATALOG_FILE = 'catalog.json';

export function recordedCatalog(home: string): unknown {
  const path = join(home, CATALOG_FILE);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}
