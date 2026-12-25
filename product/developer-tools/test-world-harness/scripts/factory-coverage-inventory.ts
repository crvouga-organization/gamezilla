// @io-wall-ok filesystem process
import { readFileSync, statSync } from 'node:fs';
import { criticalInventory } from './critical-measures';
import { list, record, text } from './factory-samples';

function pinnedPackages(path: string | undefined) {
  if (!path) throw new Error('Supply an accepted critical coverage report');
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
    throw new Error('Invalid reference report');
  const reference = record(JSON.parse(readFileSync(path, 'utf8')));
  return list(reference['packages']).map((item) => text(record(item)['name']));
}

if (import.meta.main) {
  const packages = pinnedPackages(process.argv[2]);
  process.stdout.write(JSON.stringify(criticalInventory(packages)) + '\n');
}
