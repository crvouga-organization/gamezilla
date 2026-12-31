import { timersOf } from '@platform/browser-model-harness/browser-globals';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import { ask, loadPage } from '@platform/browser-scenarios-harness/page-loads';
import type { DeviceApp, DeviceWorld, Note } from './device-world';

export function loadDevice(world: DeviceWorld, tab: Tab<DeviceApp>): void {
  loadPage(world, tab, (page, id) => ({
    id,
    page,
    device: world.startPage(page),
    calls: new Set<string>(),
    hasFailed: false,
  }));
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
