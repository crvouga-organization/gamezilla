import { defineAction } from '@platform/test-runtime-shared/define-action';
import { MAX_RETRY_MS } from '@product/feedback-client/controller';
import { DAILY_BUG_REPORT_LIMIT } from '@product/feedback-shared/bug-report';
import {
  MINUTE_MS,
  type FeedbackReportingWorld as World,
} from './report-world';

const DAY_MS = 24 * 60 * MINUTE_MS;

export const sendBugReport = defineAction({
  name: 'sendBugReport',
  pool: false,
  act: (world: World) => world.alice.send(),
});
export const sendBugReportSaying = defineAction({
  name: 'sendBugReportSaying',
  weight: 3,
  sample: () => (rng) => [
    'The board froze on move ' + String(Math.floor(rng.next() * 20)),
  ],
  act: (world: World, description: string) =>
    world.alice.sendSaying(description),
});
export const sendBugReports = defineAction({
  name: 'sendBugReports',
  pool: false,
  act: (world: World, count: number) => world.alice.sendMany(count),
});
export const passDay = defineAction({
  name: 'passDay',
  act: (world: World) => world.alice.wait(DAY_MS),
});

export const connection = defineAction({
  name: 'connection',
  sample: () => (rng) => [rng.next() < 0.5],
  act: async (world: World, online: boolean) => {
    world.app.phone.setOnline(online);
    await world.app.settle();
  },
});
export const teamStopsReceiving = defineAction({
  name: 'teamStopsReceiving',
  act: (world: World) => world.app.team.setReceiving(false),
});
export const teamReceivesAgain = defineAction({
  name: 'teamReceivesAgain',
  act: (world: World) => {
    world.app.team.setReceiving(true);
    return world.alice.wait(MAX_RETRY_MS);
  },
});

export async function restoreDelivery({ app, alice }: World): Promise<void> {
  const sent = alice.submitted().length;
  if (!sent) return;
  app.team.setReceiving(true);
  app.phone.setOnline(true);
  await app.settle();
  await alice.wait(MAX_RETRY_MS);
  const days = Math.floor((sent - 1) / DAILY_BUG_REPORT_LIMIT);
  for (let day = 0; day < days; day++) await alice.wait(DAY_MS);
}

export const deviceSendsAgain = defineAction({
  name: 'deviceSendsAgain',
  act: async (world: World) => {
    if (!world.app.phone.connection.online()) return;
    await world.app.team.receiveAgain();
    await world.app.settle();
  },
});
