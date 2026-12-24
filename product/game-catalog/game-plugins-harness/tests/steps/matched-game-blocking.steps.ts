import {
  blockPerson,
  openPersonFromSearch,
} from '@product/friends-harness/person-actions';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import { Given } from '@product/test-world-harness/define';
import { pairedAt } from './matched-game';

Given(
  '{actor} blocked {actor} after they were paired',
  async (w, actor: string, blocked: string) => {
    await pairedAt(w, actor, blocked);
    await prepareNamedFriend(w.s, actor);
    await prepareNamedFriend(w.s, blocked);
    await w.s.apply(openPersonFromSearch, actor, blocked);
    await w.s.apply(blockPerson, actor, blocked);
  }
);
