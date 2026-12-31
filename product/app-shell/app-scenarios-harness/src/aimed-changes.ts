import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { oneOf } from '@product/product-server-harness/arguments';
import {
  aimAt,
  planFor,
} from '@product/question-scenarios-harness/aimed-plans';
import type { Asked } from '@product/question-scenarios-harness/questions';
import { standingQuestionsOf } from '@product/question-scenarios-harness/questions';
import type { AppWorld, Phone } from './app-world';
import { giveErrand, lookAtServer, phoneOf, runningPhones } from './app-world';

const OPENED_SHARE = 0.7;

const openedOn = ({ screens }: Phone): readonly Asked[] =>
  [...screens.values()].map(({ asked }) => asked);

function somethingShown(world: AppWorld, rng: Rng) {
  const running = runningPhones(world);
  const opened = running.filter(({ screens }) => screens.size > 0);
  const isOpened = opened.length > 0 && rng.next() < OPENED_SHARE;
  const looker = oneOf(rng, isOpened ? opened : running);
  const shown = isOpened
    ? openedOn(looker)
    : standingQuestionsOf(looker.device.member);
  return { looker: looker.device, asked: oneOf(rng, shown) };
}

const shownOn = (phone: Phone, question: string): Asked | undefined =>
  [...standingQuestionsOf(phone.device.member), ...openedOn(phone)].findLast(
    (asked) => asked.question === question
  );

export const changesWhatIsShown = defineAction<
  AppWorld,
  [string, string, number]
>({
  name: 'changesWhatIsShown',
  weight: 40,
  enabled: (world) => runningPhones(world).length > 0,
  sample: (world) => (rng) => [...aimAt(somethingShown(world, rng), rng)],
  act: async (world, name, question, luck) => {
    const phone = phoneOf(world, name);
    const asked = shownOn(phone, question);
    if (asked === undefined) return;
    lookAtServer(world);
    const plan = await planFor(world, { looker: phone.device, asked }, luck);
    if (plan.length > 0) world.apps.memory.aimedChanges += 1;
    for (const { device, ...errand } of plan)
      await giveErrand(world, phoneOf(world, device.name), errand);
  },
});
