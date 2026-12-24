// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RegressionCase } from './regression-case';
import { parseRegressionCase } from './regression-case';

export function readRegressionCorpus(dir: string): readonly RegressionCase[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const regression = parseRegressionCase(
        JSON.parse(readFileSync(join(dir, name), 'utf8'))
      );
      if (`${regression.id}.json` !== name)
        throw new Error(`${name} holds the regression case ${regression.id}`);
      return regression;
    });
}
