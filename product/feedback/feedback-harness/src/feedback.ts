// @io-wall-ok platform
import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { MAX_RETRY_MS } from '@product/feedback-client/controller';
import { DAILY_BUG_REPORT_LIMIT } from '@product/feedback-shared/bug-report';
import {
  type ApplicationCondition,
  EXAMPLE_ACCOUNT,
  EXAMPLE_TROUBLE,
  EXAMPLE_VERSION,
  type ExampleApp,
} from './example-app';
import type { ExampleFile, ExamplePerson } from './example-person';
import { screen } from './example-person-screen';

const SECOND_MS = 1000;
const SHORT_HOLD_MS = 900;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export type FeedbackReportingWorld = {
  readonly session: Session;
  readonly app: ExampleApp;
  readonly alice: ExamplePerson;
};
type World = FeedbackReportingWorld;

export const applicationCondition = defineAction({
  name: 'applicationCondition',
  pool: false,
  act: (world: World, condition: ApplicationCondition) =>
    world.app.boot(condition),
});
export const reopenApp = defineAction({
  name: 'reopenApp',
  act: (world: World) => world.app.reopen(),
});
export const becomeGuest = defineAction({
  name: 'becomeGuest',
  pool: false,
  act: (world: World) => world.app.setGuest(true),
});
export const signIn = defineAction({
  name: 'signIn',
  pool: false,
  act: (world: World) => world.app.setGuest(false),
});
export const useAnotherDevice = defineAction({
  name: 'useAnotherDevice',
  pool: false,
  act: (world: World) => world.app.useAnotherDevice(),
});
export const useKeyboardAlone = defineAction({
  name: 'useKeyboardAlone',
  pool: false,
  act: (world: World) => world.alice.useKeyboardAlone(),
});
export const listenToApp = defineAction({
  name: 'listenToApp',
  pool: false,
  act: (world: World) => world.app.settle(),
});
export const moveKeyboardThroughBugReport = defineAction({
  name: 'moveKeyboardThroughBugReport',
  pool: false,
  act: (world: World) => world.alice.moveKeyboardThroughBugReport(),
});
export const chooseToReport = defineAction({
  name: 'chooseToReport',
  pool: false,
  act: (world: World) => world.alice.chooseToReport(),
});
export const closeBugReport = defineAction({
  name: 'closeBugReport',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-close'),
});
export const describeBug = defineAction({
  name: 'describeBug',
  pool: false,
  act: (world: World, description: string) => world.alice.describe(description),
});
export const describeBugAtLength = defineAction({
  name: 'describeBugAtLength',
  pool: false,
  act: (world: World, characters: number) =>
    world.alice.describe(
      'The board froze. '.repeat(characters).slice(0, characters)
    ),
});
export const addToDescription = defineAction({
  name: 'addToDescription',
  pool: false,
  act: (world: World) => world.alice.addToDescription(' And once more.'),
});
export const discardDraft = defineAction({
  name: 'discardDraft',
  pool: false,
  act: (world: World) => world.alice.discardDraft(),
});
export const comeBackToDraft = defineAction({
  name: 'comeBackToDraft',
  pool: false,
  act: (world: World, minutes: number) =>
    world.alice.comeBackAfter(minutes * MINUTE_MS),
});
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

export const threeFingerPress = defineAction({
  name: 'threeFingerPress',
  pool: false,
  act: (world: World) => world.alice.holdFingers(3, SECOND_MS),
});
export const holdFingersStill = defineAction({
  name: 'holdFingersStill',
  pool: false,
  act: (world: World, fingers: number) =>
    world.alice.holdFingers(fingers, SECOND_MS),
});
export const liftFingersEarly = defineAction({
  name: 'liftFingersEarly',
  pool: false,
  act: (world: World, fingers: number) =>
    world.alice.holdFingers(fingers, SHORT_HOLD_MS),
});
export const reportBugAbout = defineAction({
  name: 'reportBugAbout',
  pool: false,
  act: (world: World, name: string) => world.alice.reportBugAbout(name),
});
export const deviceTakesNoScreenshot = defineAction({
  name: 'deviceTakesNoScreenshot',
  pool: false,
  act: (world: World) => world.app.phone.setTakesScreenshots(false),
});
export const deviceCompressesNoVideos = defineAction({
  name: 'deviceCompressesNoVideos',
  pool: false,
  act: (world: World) => world.app.phone.setCompressesVideos(false),
});
export const removeScreenshot = defineAction({
  name: 'removeScreenshot',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-remove-screenshot'),
});
export const addFiles = defineAction({
  name: 'addFiles',
  pool: false,
  act: (world: World, files: readonly ExampleFile[]) =>
    world.alice.addFiles(files),
});
export const dropFiles = defineAction({
  name: 'dropFiles',
  pool: false,
  act: (world: World, files: readonly ExampleFile[]) =>
    world.alice.dropFiles(files),
});
export const dragFilesOver = defineAction({
  name: 'dragFilesOver',
  pool: false,
  act: (world: World, file: ExampleFile) => world.alice.dragFilesOver(file),
});
export const dragFilesAway = defineAction({
  name: 'dragFilesAway',
  pool: false,
  act: (world: World, file: ExampleFile) => world.alice.dragFilesAway(file),
});
export const removeAttachment = defineAction({
  name: 'removeAttachment',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-remove-attachment'),
});
export const haveAttachments = defineAction({
  name: 'haveAttachments',
  pool: false,
  act: (world: World, count: number) => world.alice.haveAttachments(count),
});
export const haveScreenshots = defineAction({
  name: 'haveScreenshots',
  pool: false,
  act: (world: World, count: number) => world.alice.haveScreenshots(count),
});

export const openSettings = defineAction({
  name: 'openSettings',
  pool: false,
  act: (world: World) => world.alice.press('example-settings'),
});
export const waitMinutes = defineAction({
  name: 'waitMinutes',
  pool: false,
  act: (world: World, minutes: number) => world.alice.wait(minutes * MINUTE_MS),
});
export const runIntoTrouble = defineAction({
  name: 'runIntoTrouble',
  pool: false,
  act: (world: World) => world.app.runIntoTrouble(),
});
export const typeInApp = defineAction({
  name: 'typeInApp',
  pool: false,
  act: (world: World, text: string) => world.alice.type(text),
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

const deviceSendsAgain = defineAction({
  name: 'deviceSendsAgain',
  act: async (world: World) => {
    if (!world.app.phone.connection.online()) return;
    await world.app.team.receiveAgain();
    await world.app.settle();
  },
});

export const readOpenBugReports = (_world: World) => screen.openBugReports();
export const readDescription = (_world: World) => screen.description();
export const readScreenshots = (_world: World) => screen.screenshots();
export const readAttachments = (_world: World) => screen.attachments();
export const readShowsWhereToDrop = (_world: World) =>
  screen.showsWhereToDrop();
export const readHeardAttachments = (_world: World) =>
  screen.heardAttachments();
export const readNotice = (_world: World) => screen.notice();
export const readToldAboutDebugInfo = (_world: World) =>
  screen.toldAboutDebugInfo();
export const readDraft = async (world: World) => {
  const draft = await world.app.draft();
  const kept = {
    described: draft.description !== '',
    screenshots: draft.screenshots.length,
    attachments: draft.attachments.length,
  };
  return kept.described || kept.screenshots > 0 || kept.attachments > 0
    ? kept
    : null;
};
export const readScreenshotShowsBugReport = (world: World) =>
  world.app.phone.lastScreenshotShowsBugReport();

export const readScreenshotMarks = (world: World): string | null => {
  const marked = world.app.phone.lastScreenshotMarks();
  if (marked === undefined) throw new Error('No screenshot was taken');
  if (marked === null) return null;
  const things = [
    ...document.querySelectorAll<HTMLElement>('main button, main input'),
  ].filter((thing) => {
    const box = thing.getBoundingClientRect();
    return (
      box.x === marked.x &&
      box.y === marked.y &&
      box.width === marked.width &&
      box.height === marked.height
    );
  });
  const [thing, ...others] = things;
  return thing && others.length === 0 ? accessibleName(thing) : '';
};

export const readDescriptionFull = (_world: World) =>
  screen.toldDescriptionIsFull();
export const readKeyboardInBugReport = (_world: World) =>
  screen.keyboardInBugReport();
export const readKeyboardOnDescription = (_world: World) =>
  screen.keyboardOnDescription();
export const readKeyboardPlace = (_world: World) => screen.keyboardPlace();
export const readKeyboardBeforeOpening = (world: World) =>
  world.alice.keyboardBeforeOpening();
export const readKeyboardVisits = (world: World) =>
  world.alice.keyboardVisits();
export const readKeyboardStops = (_world: World) => screen.keyboardStops();
export const readHeardControls = (_world: World) => screen.heardControls();
export const readHeardNotice = (_world: World) => screen.heardNotice();
export const readHeardScreenshots = (_world: World) =>
  screen.heardScreenshots();

function under(issue: string, heading: string): string {
  const from = issue.indexOf(heading);
  if (from < 0) return '';
  return /`{3,}\w*\n([\s\S]*?)\n`{3,}/.exec(issue.slice(from))?.[1] ?? '';
}

function aboutIn(issue: string): string | null {
  if (issue.includes('**About** nothing in particular')) return null;
  return /\nName `([^`]*)`/.exec(issue)?.[1] ?? '';
}

const describedIn = (issue: string): string =>
  under(issue, '**What happened**');

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return {};
  return Object.fromEntries(Object.entries(value));
}

export const readTeamBugReportCount = async (world: World) =>
  (await world.app.team.received()).length;

export const readTeamBugReportsSaying = async (
  world: World,
  description: string
) =>
  (await world.app.team.received()).filter(
    (received) => describedIn(received.issue) === description
  ).length;

function sentBy(issue: string) {
  const said = /\*\*Sent by\*\* (.*)/.exec(issue)?.[1] ?? '';
  return {
    guest: said === 'a guest',
    account: /^account `(.*)`$/.exec(said)?.[1] ?? null,
  };
}

export const readTeamBugReport = async (world: World) => {
  const newest = (await world.app.team.received()).at(-1);
  if (!newest) return null;
  const { report, issue } = newest;
  const ledUpTo = under(issue, 'What led up to it');
  const details = recordOf(JSON.parse(under(issue, 'Device and app') || '{}'));
  const sender = sentBy(issue);
  return {
    description: describedIn(issue),
    about: aboutIn(issue),
    screenshots: (issue.match(/!\[Screenshot \d+\]/g) ?? []).length,
    attachments: (issue.match(/^- \[.*\]\(.*\/attachments\/\d+\)/gm) ?? [])
      .length,
    ledUpTo,
    showsTrouble: ledUpTo.includes(EXAMPLE_TROUBLE),
    namesDevice:
      recordOf(details['device'])['agent'] === window.navigator.userAgent,
    namesVersion: recordOf(details['app'])['version'] === EXAMPLE_VERSION,
    fromGuest: sender.guest,
    namesAccount: sender.account === EXAMPLE_ACCOUNT,
    everything: `${issue}\n${JSON.stringify(report)}`,
  };
};

export const FEEDBACK_ACTIONS = [
  applicationCondition,
  reopenApp,
  becomeGuest,
  signIn,
  useAnotherDevice,
  useKeyboardAlone,
  listenToApp,
  moveKeyboardThroughBugReport,
  chooseToReport,
  closeBugReport,
  describeBug,
  describeBugAtLength,
  addToDescription,
  discardDraft,
  comeBackToDraft,
  sendBugReport,
  sendBugReportSaying,
  sendBugReports,
  passDay,
  threeFingerPress,
  holdFingersStill,
  liftFingersEarly,
  reportBugAbout,
  deviceTakesNoScreenshot,
  deviceCompressesNoVideos,
  removeScreenshot,
  addFiles,
  dropFiles,
  dragFilesOver,
  dragFilesAway,
  removeAttachment,
  haveAttachments,
  haveScreenshots,
  openSettings,
  waitMinutes,
  runIntoTrouble,
  typeInApp,
  connection,
  teamStopsReceiving,
  teamReceivesAgain,
  deviceSendsAgain,
] as const;
