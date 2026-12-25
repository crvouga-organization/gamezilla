import {
  blockPerson,
  openPersonFromSearch,
} from '@libs/friends-harness-ts/person-actions';
import {
  harassmentReportStored,
  noLocalReports,
} from '@libs/friends-harness-ts/relationship-reads';
import { Then, When } from '@libs/harness-ts/define';
import type { Actor } from '@libs/harness-ts/parameter-types';

When(
  '{actor} reports {actor} for harassment and blocks him',
  async (w, actor: Actor, other: Actor) => {
    await w.s.apply(openPersonFromSearch, actor, other);
    await w.s.apply(blockPerson, actor, other, 'harassment');
  }
);
Then(
  "the team has {actor}'s harassment report about {actor}",
  async (w, actor: Actor, other: Actor) => {
    await w.s.until((s) => harassmentReportStored(s, actor, other));
  }
);
Then(
  'neither {actor} nor {actor} has report evidence on their device',
  async (w, first: Actor, second: Actor) => {
    for (const actor of [first, second]) {
      if (!(await w.s.read(noLocalReports, actor)))
        throw new Error('Report evidence synced to an ordinary player');
    }
  }
);
