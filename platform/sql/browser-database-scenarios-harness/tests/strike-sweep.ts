import { present } from '@platform/assert-shared/present';
import { sweepSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { strikesAmidWork } from '../src/strikes';
import { BROWSER_DATABASE_TARGETS } from '../src/targets';
import type { Kind } from './faulty-browser';

export function sweepStrikes(kind: Kind, half?: 0 | 1): void {
  const id = `browser-database/${kind}`;
  const target = present(
    BROWSER_DATABASE_TARGETS.find((known) => known.id === id),
    id
  );
  sweepSuite(
    target,
    strikesAmidWork(target).filter(
      (_strike, at) => half === undefined || at % 2 === half
    )
  );
}
