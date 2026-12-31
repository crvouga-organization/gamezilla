import {
  blockPerson,
  openPersonFromSearch,
  reportPerson,
} from '@product/friends-harness/person-actions';
import {
  harassmentReportStored,
  noLocalReports,
  playerReportStored,
} from '@product/friends-harness/relationship-reads';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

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

When(
  '{actor} reports {actor} for suspected cheating without blocking',
  async (w, actor: Actor, other: Actor) => {
    await w.s.apply(openPersonFromSearch, actor, other);
    await w.s.apply(reportPerson, actor, other, 'cheating');
  }
);
Then(
  "the team has {actor}'s suspected cheating report about {actor}",
  async (w, actor: Actor, other: Actor) => {
    await w.s.until((s) => playerReportStored(s, actor, other, 'cheating'));
  }
);
