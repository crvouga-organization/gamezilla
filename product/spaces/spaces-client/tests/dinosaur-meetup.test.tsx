import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SpacePerson } from '@product/space-ui-client/visit';
import {
  LobbyDinosaur,
  type Meetup,
  responseWindow,
} from '@product/spaces-device-shared/dinosaur-meetup';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { type ComponentProps, createSignal, flush } from 'solid-js';
import { DinosaurLobby } from '../src/dinosaur-meetup';

afterEach(cleanup);

const people: readonly SpacePerson[] = [
  { id: 'me', name: 'Ari', you: true, kind: 'person' },
  { id: 'friend', name: 'Bao', kind: 'person' },
];
const invitation: Meetup = {
  from: 'friend',
  to: 'me',
  request: 'live',
  phase: 'asked',
  repeat: 0,
  turn: 1,
  activity: 'dance',
};

function lobby() {
  const time = createHarnessClock();
  const [online, connect] = createSignal(true);
  const [active, show] = createSignal(true);
  const [controller, transfer] = createSignal(true);
  const [members, change] = createSignal(people);
  const sent: unknown[] = [];
  const listeners = new Set<(event: Meetup) => void>();
  const client: NonNullable<
    ComponentProps<typeof DinosaurLobby>['connection']
  > = {
    send: (message) => sent.push(message),
    listen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ScreenActivityContext value={{ active }}>
          <DinosaurLobby
            people={members()}
            connection={online() ? client : null}
            controls={controller()}
          />
        </ScreenActivityContext>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    sent,
    show,
    listeners,
    connect,
    transfer,
    change,
    clock: time.clock,
    invite() {
      for (const listen of listeners) listen(invitation);
      flush();
    },
  };
}

test('a hidden space leaves the lobby, drops its listener and resumes without replaying invitations', () => {
  const app = lobby();
  app.invite();
  app.show(false);
  flush();
  expect(app.listeners.size).toBe(0);
  expect(screen.queryByTestId('space-dinosaur-pair')).toBeNull();
  app.show(true);
  flush();
  expect(app.listeners.size).toBe(1);
  expect(screen.queryByTestId('pet-accept')).toBeNull();
  expect(app.sent).toEqual(
    [true, false, true].map((ready) => LobbyDinosaur({ ready }))
  );
});

test('switching to a mirror cannot send a stale opt-out or a decline on the controlling device’s behalf', () => {
  const app = lobby();
  app.invite();
  expect(screen.queryByTestId('pet-accept')).not.toBeNull();
  app.transfer(false);
  flush();
  expect(screen.queryByTestId('pet-accept')).toBeNull();
  fireEvent.click(screen.getByTestId('pet-mute'));
  flush();
  expect(app.sent).toEqual([LobbyDinosaur({ ready: true })]);
});

test('an invitation is not replayed after reconnect, and mute lasts across subsequent reconnects', () => {
  const app = lobby();
  app.invite();
  app.connect(false);
  flush();
  expect(screen.queryByTestId('space-dinosaur-pair')).toBeNull();
  app.connect(true);
  flush();
  expect(screen.queryByTestId('pet-accept')).toBeNull();
  app.invite();
  app.clock.advance(responseWindow);
  flush();
  expect(screen.queryByTestId('pet-accept')).toBeNull();
  fireEvent.click(screen.getByTestId('pet-mute'));
  flush();
  app.connect(false);
  flush();
  app.connect(true);
  flush();
  app.invite();
  expect(screen.queryByTestId('space-dinosaur-pair')).toBeNull();
  expect(app.sent).toEqual(
    [true, false, true, false].map((ready) => LobbyDinosaur({ ready }))
  );
});

test('ordinary roster refreshes leave interactions alone and going away removes the controls', () => {
  const app = lobby();
  app.change(people.map((person) => ({ ...person })));
  flush();
  expect(app.sent).toEqual([LobbyDinosaur({ ready: true })]);
  app.change(
    people.map((person) =>
      person.you ? { ...person, status: 'away' } : person
    )
  );
  flush();
  expect(app.sent.at(-1)).toEqual(LobbyDinosaur({ ready: false }));
  expect(screen.queryByTestId('pet-ask-wave')).toBeNull();
  expect(screen.queryByTestId('space-dinosaur-pair')).toBeNull();
});
