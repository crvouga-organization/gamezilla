import { present } from '@platform/assert-shared/present';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import { ask, loadPage } from './page-loads';
import type {
  ServerSpace,
  SoloApp,
  SoloSpace,
  SoloWorld,
  Wish,
} from './solo-world';

export function loadSolo(world: SoloWorld, tab: Tab<SoloApp>): void {
  loadPage(world, tab, (page, id) => ({
    id,
    page,
    spaces: world.startPage(page),
    calls: new Set<string>(),
  }));
}

function onServer({ server }: SoloWorld, { id }: SoloSpace): ServerSpace {
  return present(server.get(id), `the server knows ${id}`);
}

function refusesSpaces({ browser, network }: SoloWorld): boolean {
  const { refusedAfterMs } = network;
  const isRefused = refusedAfterMs !== null;
  browser.troubles.recorder.visit(
    'serverRefuses',
    [refusedAfterMs ?? 0],
    isRefused
  );
  return isRefused;
}

/**
 * The server starts a space once and never starts a stopped one again. Its
 * answer takes as long as the way there, and a page that ended misses it.
 */
function serverFor(
  world: SoloWorld,
  app: SoloApp,
  space: SoloSpace,
  wayMs: number
) {
  const { browser, server } = world;
  const way = (): Promise<void> =>
    new Promise((resolve) => {
      timersOf(browser, app.page.thread).setTimeout(resolve, wayMs);
    });
  const send = async (change: () => void): Promise<void> => {
    await way();
    change();
    await way();
  };
  const rename = (title: string): Promise<void> =>
    send(() => {
      onServer(world, space).title = title;
    });
  return {
    upload: async (title: string | null): Promise<void> => {
      await way();
      const isRefused = !server.has(space.id) && refusesSpaces(world);
      if (!isRefused && !server.has(space.id))
        server.set(space.id, { title: null, isStopped: false });
      await way();
      if (isRefused) throw new Error('the server refuses the space');
      if (title !== null) await rename(title);
    },
    rename,
    stop: () =>
      send(() => {
        onServer(world, space).isStopped = true;
      }),
  };
}

function nextMoment({ tally }: SoloWorld): number {
  tally.moments += 1;
  return tally.moments;
}

function wish(
  world: SoloWorld,
  app: SoloApp,
  space: SoloSpace,
  { what, work }: Pick<Wish, 'what'> & { readonly work: () => Promise<void> }
): Wish {
  const { tally, session } = world;
  tally.wishes += 1;
  const made: Wish = {
    what,
    asked: nextMoment(world),
    answered: Number.POSITIVE_INFINITY,
    answeredAt: null,
    isDone: false,
  };
  space.wishes.push(made);
  const name = typeof what === 'object' ? `rename to ${what.title}` : what;
  ask(app, `${name} ${space.id} (${String(tally.wishes)})`, work, (isDone) => {
    made.answeredAt = session.ports.clock.now();
    made.isDone = isDone;
  });
  return made;
}

export function startSpace(world: SoloWorld, app: SoloApp): SoloSpace {
  const id = `space ${String(world.spaces.length + 1)}`;
  const space: SoloSpace = { id, wishes: [], mayBeLost: false };
  world.spaces.push(space);
  wish(world, app, space, { what: 'start', work: () => app.spaces.start(id) });
  return space;
}

export function shareSpace(
  world: SoloWorld,
  app: SoloApp,
  space: SoloSpace,
  wayMs: number
): Wish {
  const { upload } = serverFor(world, app, space, wayMs);
  return wish(world, app, space, {
    what: 'share',
    work: () => app.spaces.share(space.id, upload),
  });
}

export function stopSpace(
  world: SoloWorld,
  app: SoloApp,
  space: SoloSpace,
  wayMs: number
): Wish {
  const { upload, stop } = serverFor(world, app, space, wayMs);
  return wish(world, app, space, {
    what: 'stop',
    work: () => app.spaces.stop(space.id, upload, stop),
  });
}

export function renameSpace(
  world: SoloWorld,
  app: SoloApp,
  space: SoloSpace,
  wayMs: number
): Wish {
  const title = `name ${String(world.tally.wishes + 1)}`;
  const { upload, rename } = serverFor(world, app, space, wayMs);
  return wish(world, app, space, {
    what: { title },
    work: () => app.spaces.rename(title)(space.id, upload, () => rename(title)),
  });
}
