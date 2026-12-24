import { timersOf } from '@platform/browser-model-harness/browser-globals';
import { openPage } from '@platform/browser-model-harness/browser-page';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import type { AreaStore } from '@platform/browser-model-harness/storage-areas';
import { loadAgain } from '@platform/browser-model-harness/tab-moves';
import type { DeviceApp, DeviceWorld, Note } from './device-world';

const tabAreas = new WeakMap<Tab<DeviceApp>, AreaStore>();

function areaOf({ browser }: DeviceWorld, tab: Tab<DeviceApp>): AreaStore {
  const area = tabAreas.get(tab) ?? browser.newTabArea();
  tabAreas.set(tab, area);
  return area;
}

export function loadDevice(world: DeviceWorld, tab: Tab<DeviceApp>): void {
  const { tally, browser, sharedWorkers, startPage } = world;
  tally.pages += 1;
  const id = tally.pages;
  const page = openPage(browser, sharedWorkers, {
    name: `page ${String(id)}`,
    isHidden: tab.state === 'hidden',
    tabArea: areaOf(world, tab),
    reload: () => loadAgain(world, tab, app),
  });
  const app: DeviceApp = {
    id,
    page,
    device: startPage(page),
    calls: new Set(),
    hasFailed: false,
  };
  tab.app = app;
  page.start();
}

function ask(
  { page, calls }: DeviceApp,
  what: string,
  work: () => Promise<void>,
  done: (isSaved: boolean) => void
): void {
  calls.add(what);
  page.thread.later(() => {
    void work()
      .then(
        () => done(true),
        () => done(false)
      )
      .then(() => calls.delete(what));
  });
}

export function addNote(
  world: DeviceWorld,
  app: DeviceApp,
  pauseMs: number
): Note {
  const { notes, browser, session } = world;
  const note: Note = { id: notes.length + 1, savedAt: null, mayBeLost: false };
  notes.push(note);
  const pause = (): Promise<void> =>
    new Promise((resolve) => {
      if (pauseMs === 0) resolve();
      else timersOf(browser, app.page.thread).setTimeout(resolve, pauseMs);
    });
  ask(
    app,
    `note ${String(note.id)}`,
    () => app.device.addNote(note.id, pause),
    (isSaved) => {
      if (isSaved) note.savedAt = session.ports.clock.now();
    }
  );
  return note;
}

export function signIn(
  { last, tally, session }: DeviceWorld,
  app: DeviceApp,
  how: 'in' | 'out'
): void {
  tally.people += 1;
  const person = how === 'in' ? `person ${String(tally.people)}` : null;
  ask(
    app,
    `sign ${how} ${String(tally.people)}`,
    () => app.device.signIn(person),
    (isSaved) => {
      app.hasFailed = !isSaved;
      if (isSaved)
        Object.assign(last, {
          person,
          since: session.ports.clock.now(),
          isKnown: true,
        });
    }
  );
}
