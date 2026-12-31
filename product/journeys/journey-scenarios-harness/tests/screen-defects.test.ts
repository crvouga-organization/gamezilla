import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { withoutNames } from '../src/cast';
import { breachesIn } from '../src/journey-invariants';
import { worldOf } from '../src/journey-world';
import type { Breach } from '../src/standing-rules';
import { appTarget } from '../src/targets';
import { INNOCENT, SCREEN_DEFECTS } from './app-defects';
import { brokenIn, lookWhenEveryStepWasPossible } from './defect-checks';

test.each(Object.entries(INNOCENT))(
  'the app breaks nothing in the %s scenario, and wrong screens there are caught',
  async (during, scenario) => {
    const defects = SCREEN_DEFECTS.filter((defect) => defect.during === during);
    const found = new Map<string, Breach | undefined>();
    const target = appTarget({
      look: async (s) => {
        const survey = await lookWhenEveryStepWasPossible(s);
        for (const { name, breaks, shows } of defects)
          found.set(name, breachesIn(worldOf(s), shows(survey)).get(breaks));
        return survey;
      },
    });
    expect(await brokenIn(target, scenario)).toBe('nothing');
    const claims = defects.map(({ name, breaks }) => {
      const { what } = present(found.get(name), `what is wrong: ${name}`);
      expect(what, 'one cause has one claim, whoever meets it').toBe(
        withoutNames(what)
      );
      return `${breaks}: ${what}`;
    });
    expect(new Set(claims).size, claims.join('\n')).toBe(defects.length);
  }
);
