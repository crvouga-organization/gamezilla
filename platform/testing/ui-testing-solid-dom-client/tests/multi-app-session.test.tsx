import { afterEach, expect, test } from 'bun:test';
import type { MultiAppSolidDomSession } from '@platform/ui-testing-solid-dom-client/multi-app-solid-dom-session';
import { createMultiAppSolidDomSession } from '@platform/ui-testing-solid-dom-client/multi-app-solid-dom-session';
import type { SolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { createSolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';
import { createDemoClock, DemoApp } from './demo-app';

const openSessions: MultiAppSolidDomSession[] = [];

afterEach(() => {
  for (const session of openSessions.splice(0)) session.dispose();
});

function openSession(
  options?: Parameters<typeof createMultiAppSolidDomSession>[0]
): MultiAppSolidDomSession {
  const session = createMultiAppSolidDomSession(options);
  openSessions.push(session);
  return session;
}

function actorContainer(actorId: string): Element | null {
  return document.querySelector(`[data-actor="${actorId}"]`);
}

function actorDriver(
  session: MultiAppSolidDomSession,
  harness: ReturnType<typeof createDemoClock>,
  id: string
): SolidDomDriver {
  return createSolidDomDriver({
    clock: harness.clock,
    pump: harness.pump,
    harness: {
      mount: () =>
        Promise.resolve(
          session.mountActor(id, () => <DemoApp harness={harness} />)
        ),
    },
  });
}

test('shows one actor at a time and reports focus hooks', () => {
  const events: string[] = [];
  const session = openSession({
    onActorFocus: (id) => events.push(`focus:${id}`),
    onActorBlur: (id) => events.push(`blur:${id}`),
  });
  const harness = createDemoClock();
  const alice = session.mountActor('alice', () => (
    <DemoApp harness={harness} />
  ));
  expect(session.activeActorId()).toBe('alice');
  expect(actorContainer('alice')).not.toBeNull();
  expect(alice.query('email')).not.toBeNull();

  const bob = session.mountActor('bob', () => <DemoApp harness={harness} />);
  expect(session.activeActorId()).toBe('bob');
  expect(actorContainer('alice')).toBeNull();
  expect(actorContainer('bob')).not.toBeNull();
  expect(alice.query('email')).toBeNull();
  expect(bob.query('email')).not.toBeNull();
  expect(events).toEqual(['focus:alice', 'blur:alice', 'focus:bob']);
});

test('drivers over actor facades refocus their actor before acting', async () => {
  const session = openSession();
  const harness = createDemoClock();
  const alice = actorDriver(session, harness, 'alice');
  const bob = actorDriver(session, harness, 'bob');
  await alice.launch();
  await bob.launch();
  expect(session.activeActorId()).toBe('bob');

  await alice.get('inc').tap();
  expect(session.activeActorId()).toBe('alice');
  await alice.get('count').expect.text('1');

  await bob.get('count').expect.text('0');
  expect(session.activeActorId()).toBe('bob');

  await alice.get('count').expect.text('1');
  await alice.close();
  expect(session.activeActorId()).toBeUndefined();
  await bob.close();
  expect(document.querySelector('[data-component="MultiAppHost"]')).toBeNull();
});

// regression: parked-actor-read-misses-screen
test("a parked actor's text and visibility are read from that actor", async () => {
  const session = openSession();
  const harness = createDemoClock();
  const alice = actorDriver(session, harness, 'alice');
  const bob = actorDriver(session, harness, 'bob');
  await alice.launch();
  await bob.launch();
  expect(session.activeActorId()).toBe('bob');

  expect(await alice.get('count').text()).toBe('0');
  expect(session.activeActorId()).toBe('alice');
  expect(await bob.snapshotHtml()).toContain('data-testid="count"');
  expect(session.activeActorId()).toBe('bob');
  expect(await bob.get('count').isVisible()).toBe(true);

  await alice.close();
  await bob.close();
});

test('an inventory offers what an actor sees, inside the app and in its portals, and nothing of others', async () => {
  const session = openSession();
  const harness = createDemoClock();
  const portal = document.createElement('div');
  portal.innerHTML =
    '<button data-testid="in-a-portal">Portal</button><button data-testid="twice">Portal</button>';
  const Doubled = (): JSX.Element => (
    <div>
      <div hidden>
        <button type="button" data-testid="first-is-hidden">
          Hidden
        </button>
        <button type="button" data-testid="twice">
          Hidden
        </button>
        <button type="button" data-testid="only-hidden">
          Hidden
        </button>
      </div>
      <button type="button" data-testid="first-is-hidden">
        Shown
      </button>
    </div>
  );
  const alice = createSolidDomDriver({
    clock: harness.clock,
    pump: harness.pump,
    harness: {
      mount: () => Promise.resolve(session.mountActor('alice', Doubled)),
    },
  });
  const bob = actorDriver(session, harness, 'bob');
  await alice.launch();
  await bob.launch();
  document.body.append(portal);
  try {
    const { pressables } = await alice.inventory();
    expect(pressables.map(({ testId, text }) => [testId, text])).toEqual([
      ['first-is-hidden', 'Shown'],
      ['in-a-portal', 'Portal'],
      ['twice', 'Portal'],
    ]);
    for (const { testId } of pressables)
      expect(await alice.get(testId).isVisible()).toBe(true);
    expect(await alice.get('only-hidden').isVisible()).toBe(false);
  } finally {
    portal.remove();
    await alice.close();
    await bob.close();
  }
});

test('a click is heard page-wide only by the app on the clicked device', async () => {
  const session = openSession();
  const harness = createDemoClock();
  const heard: string[] = [];
  const Listening = (props: { readonly name: string }): JSX.Element => {
    const hear = () => heard.push(props.name);
    document.addEventListener('click', hear);
    onCleanup(() => document.removeEventListener('click', hear));
    return (
      <button type="button" data-testid="button">
        Press
      </button>
    );
  };
  const devices = ['alice', 'bob'].map((name) =>
    createSolidDomDriver({
      clock: harness.clock,
      pump: harness.pump,
      harness: {
        mount: () =>
          Promise.resolve(
            session.mountActor(name, () => <Listening name={name} />)
          ),
      },
    })
  );
  for (const device of devices) await device.launch();
  for (const device of devices) await device.get('button').tap();
  expect(heard).toEqual(['alice', 'bob']);
  for (const device of devices) await device.close();
  document.body.click();
  expect(heard).toEqual(['alice', 'bob']);
});

test('unmountActor disposes the root and dispose clears everything', () => {
  let disposed = 0;
  const session = openSession();
  const Tracked = (): JSX.Element => {
    onCleanup(() => {
      disposed += 1;
    });
    return <div data-testid="tracked" />;
  };
  const app = session.mountActor('alice', () => <Tracked />);
  session.mountActor('bob', () => <Tracked />);
  expect(disposed).toBe(0);
  session.unmountActor('bob');
  expect(disposed).toBe(1);
  expect(session.activeActorId()).toBeUndefined();
  expect(app.query('tracked')).toBeNull();
  session.unmountActor('missing');
  session.dispose();
  expect(disposed).toBe(2);
  expect(document.querySelector('[data-component="MultiAppHost"]')).toBeNull();
  expect(() => session.mountActor('alice', () => <Tracked />)).not.toThrow();
});

test('setActorViewport updates actor container geometry and layout measurement', async () => {
  const session = openSession();
  const harness = createDemoClock();
  const driver = createSolidDomDriver({
    clock: harness.clock,
    pump: harness.pump,
    harness: {
      mount: () =>
        Promise.resolve(
          session.mountActor('alice', () => (
            <div data-testid="full" style={{ width: '100%', height: '100%' }}>
              Full
            </div>
          ))
        ),
    },
  });
  await driver.launch();
  const before = await driver.get('full').layout();
  expect(before?.width).toBe(390);
  expect(before?.height).toBe(844);

  session.setActorViewport('alice', { width: 1280, height: 800 });
  const after = await driver.get('full').layout();
  expect(after?.width).toBe(1280);
  expect(after?.height).toBe(800);
  await driver.close();
});
