import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import { AWAKE, openApps } from '@platform/browser-model-harness/browser-tabs';
import { openTab, showTab } from '@platform/browser-model-harness/tab-moves';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import { addNote, signIn } from './device-work';
import type { DeviceApp, DeviceWorld } from './device-world';
import { keptPerson } from './device-world';

const LONGEST_BUSY_MS = 9_001;
const TAKE_OVER_MS = 12_000;
const LONGEST_EDIT_MS = 13_000;
const NEWS_MS = 1_000;

type Probe = ScenarioProbe<DeviceWorld>;

function judgeUploads(
  { findings, tabs, browser }: DeviceWorld,
  running: readonly Tab<DeviceApp>[],
  when: string
): void {
  const apps = running.flatMap(({ app }) => (app === null ? [] : [app]));
  if (apps.length === 0 || apps.some(({ device }) => device.uploads())) return;
  const keeper = tabs.find(
    ({ state, app }) =>
      state === 'left' &&
      app !== null &&
      browser.locks.heldBy(app.page.thread).length > 0
  );
  if (keeper !== undefined)
    breakRule(
      findings,
      'hands over',
      `${when}, the left tab ${String(keeper.at)} keeps the duty`
    );
  const pages = apps.map(({ id }) => id).join(', ');
  breakRule(findings, 'uploads', `${when}, none of the pages ${pages} uploads`);
}

function judgeAnswers(world: DeviceWorld): void {
  const waiting = openApps(world).flatMap(({ id, calls }) =>
    [...calls].map((call) => `${call} on page ${String(id)}`)
  );
  if (waiting.length > 0)
    breakRule(world.findings, 'answered', waiting.join(', '));
}

function judgeViews(world: DeviceWorld): void {
  const person = keptPerson(world);
  for (const { id, device, hasFailed } of openApps(world)) {
    if (hasFailed || device.person() === person) continue;
    breakRule(
      world.findings,
      'views',
      `page ${String(id)} shows ${String(device.person())}, and ${String(person)} is signed in`
    );
  }
}

async function everyTabWorks({ run, surface: world }: Probe): Promise<void> {
  const { tabs, findings, notes } = world;
  const closed = tabs.find(({ state }) => state === 'closed');
  if (closed !== undefined) openTab(world, closed.at);
  const before = notes.length;
  for (const app of openApps(world)) {
    addNote(world, app, 1);
    signIn(world, app, 'in');
  }
  await run.advanceTime(TAKE_OVER_MS);
  const unsaved = notes.slice(before).filter(({ savedAt }) => savedAt === null);
  if (unsaved.length > 0)
    breakRule(findings, 'works', `${String(unsaved.length)} notes are unsaved`);
}

export async function settleDevice(probe: Probe): Promise<void> {
  const { run, surface: world } = probe;
  const { browser, tabs } = world;
  browser.deviceArea.limitTo(null);
  await run.advanceTime(LONGEST_BUSY_MS + TAKE_OVER_MS);
  judgeUploads(
    world,
    tabs.filter(({ state }) => AWAKE.includes(state)),
    'while other tabs are away'
  );
  for (const { at } of tabs) showTab(world, at);
  await run.advanceTime(LONGEST_EDIT_MS * (world.notes.length + 1));
  judgeAnswers(world);
  judgeUploads(world, tabs, 'with every tab shown');
  if (browser.troubles.areasAreRefused) return;
  judgeViews(world);
  await everyTabWorks(probe);
  await run.advanceTime(NEWS_MS);
  judgeViews(world);
}
