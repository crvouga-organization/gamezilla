import { openApps } from '@platform/browser-model-harness/browser-tabs';
import { openTab, showTab } from '@platform/browser-model-harness/tab-moves';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import { renameSpace, shareSpace, startSpace, stopSpace } from './solo-work';
import type { SoloApp, SoloWorld } from './solo-world';
import { judgeSolo, keptSpaces } from './solo-world';

const LONGEST_BUSY_MS = 9_001;
const LONGEST_WISH_MS = 5_000;
const NEWS_MS = 1_000;

type Probe = ScenarioProbe<SoloWorld>;

const waitingCalls = (world: SoloWorld): readonly string[] =>
  openApps(world).flatMap(({ id, calls }) =>
    [...calls].map((call) => `${call} on page ${String(id)}`)
  );

type Shown = {
  readonly title: string | null;
  readonly stopped?: boolean | undefined;
  readonly sharing?: boolean | undefined;
};

function describe(spaces: Iterable<readonly [string, Shown]>): string {
  return [...spaces]
    .map(([id, { title, stopped, sharing }]) =>
      [
        `${id} called ${String(title)}`,
        ...(stopped === true ? ['stopped'] : []),
        ...(sharing === true ? ['on its way'] : []),
      ].join(' ')
    )
    .sort()
    .join(', ');
}

function judgeViews(world: SoloWorld): void {
  const kept = describe(keptSpaces(world));
  for (const { id, spaces } of openApps(world)) {
    const shown = describe(spaces.shown());
    if (shown !== kept)
      breakRule(
        world.findings,
        'views',
        `page ${String(id)} shows ${shown || 'nothing'}, and ${kept || 'nothing'} is kept`
      );
  }
}

/** Whoever opens a space whose share was interrupted finishes the share. */
async function openEverySpace({ run, surface: world }: Probe): Promise<void> {
  const [app] = openApps(world);
  if (app === undefined) return;
  for (const space of world.spaces)
    if (app.spaces.shown().get(space.id)?.sharing === true)
      shareSpace(world, app, space, 1);
  await run.advanceTime(NEWS_MS);
  const half = [...keptSpaces(world)].filter(([, { sharing }]) => sharing);
  if (half.length > 0) breakRule(world.findings, 'finishes', describe(half));
}

async function everyTabWorks({ run, surface: world }: Probe): Promise<void> {
  const closed = world.tabs.find(({ state }) => state === 'closed');
  if (closed !== undefined) openTab(world, closed.at);
  const apps = openApps(world);
  const before = world.spaces.length;
  const inEveryTab = async (
    work: (app: SoloApp, at: number) => void
  ): Promise<void> => {
    apps.forEach(work);
    await run.advanceTime(NEWS_MS);
  };
  await inEveryTab((app) => startSpace(world, app));
  const fresh = world.spaces.slice(before);
  const beside = (at: number) => fresh.slice((at + 1) % fresh.length)[0];
  for (const work of [renameSpace, shareSpace, renameSpace, stopSpace])
    await inEveryTab((app, at) => {
      const space = beside(at);
      if (space !== undefined) work(world, app, space, 1);
    });
  const failed = fresh.filter(({ wishes }) =>
    wishes.some(({ isDone }) => !isDone)
  );
  if (failed.length > 0)
    breakRule(
      world.findings,
      'works',
      `${failed.map(({ id }) => id).join(', ')} could not be used`
    );
}

export async function settleSolo(probe: Probe): Promise<void> {
  const { run, surface: world } = probe;
  const { browser, tabs, network, findings } = world;
  browser.deviceArea.limitTo(null);
  network.refusedAfterMs = null;
  for (const { at } of tabs) showTab(world, at);
  await run.advanceTime(
    LONGEST_BUSY_MS + LONGEST_WISH_MS * (world.tally.wishes + 1)
  );
  const waiting = waitingCalls(world);
  if (waiting.length > 0) breakRule(findings, 'answered', waiting.join(', '));
  if (browser.troubles.areasAreRefused) return;
  judgeViews(world);
  await openEverySpace(probe);
  await everyTabWorks(probe);
  judgeViews(world);
  judgeSolo(world);
}
