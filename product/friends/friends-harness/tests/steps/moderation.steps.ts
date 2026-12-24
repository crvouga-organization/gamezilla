import { friendRequestCardText } from '@product/friends-harness/friends-ui-reads';
import { Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { recall } from '@product/test-world-harness/spec-world';
import { standInNameOf } from '@product/profile-harness/profile-ui-reads';
import { rememberedUsername } from '@product/profile-harness/remembered-username';

const SECOND_MS = 1_000;
const ASKER = 'moderation:asker';

Then(
  "{actor}'s inbox shows a friend request from {actor}'s stand-in name within {int} seconds",
  async (w, actor: Actor, from: Actor, seconds: number) => {
    const standIn = await w.s.read(standInNameOf, from);
    if (standIn === null) throw new Error(`${from} has no profile yet`);
    const card = rememberedUsername(w, from);
    w.memo.set(ASKER, card);
    await w.s.until((surf) => friendRequestCardText(surf, actor, card), {
      pred: (text) => text?.includes(standIn) === true,
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor}'s inbox does not show {username}",
  async (w, actor: Actor, username: string) => {
    const card = String(recall(w, ASKER));
    await w.s.until((surf) => friendRequestCardText(surf, actor, card), {
      pred: (text) => text !== null && !text.includes(username),
    });
  }
);
