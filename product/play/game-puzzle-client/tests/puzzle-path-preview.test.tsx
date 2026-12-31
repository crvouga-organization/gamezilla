import { afterEach, expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createPuzzlePathPreview } from '@product/game-puzzle-client/use-puzzle-path-preview';
import { PreviewPuzzlePath } from '@product/spaces-shared/space-device-control';
import { cleanup, render } from '@solidjs/testing-library';
import { createEffect, createSignal, flush } from 'solid-js';

afterEach(cleanup);
type Preview = ReturnType<typeof PreviewPuzzlePath>['payload'];
const start = { attemptId: 'first', positionId: 'empty' };
function deviceRoom() {
  const sent: Preview[] = [];
  const listeners = new Set<(value: Preview) => void>();
  const live = {
    send(message: ReturnType<typeof PreviewPuzzlePath>) {
      sent.push(message.payload);
      return 'sent';
    },
    on(tag: typeof PreviewPuzzlePath, receive: (value: Preview) => void) {
      expect(tag).toBe(PreviewPuzzlePath);
      listeners.add(receive);
      return () => {
        listeners.delete(receive);
      };
    },
  };
  return {
    sent,
    live,
    listeners,
    deliver: (preview: Preview) => {
      for (const read of listeners) read(preview);
    },
  };
}
function setup(follower = false, line: 'connecting' | 'open' = 'open') {
  const a = deviceRoom(),
    b = deviceRoom();
  const [room, setRoom] = createSignal<typeof a | undefined>(
    line === 'open' ? a : undefined
  );
  const [following, setFollowing] = createSignal(follower);
  const [scope, setScope] = createSignal(start);
  const { clock, timers } = createHarnessClock();
  let preview: ReturnType<typeof createPuzzlePathPreview> | undefined;
  function Player() {
    preview = createPuzzlePathPreview(room, following, scope);
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Player />
    </ClockProvider>
  ));
  flush();
  if (!preview) throw new Error('Player did not mount');
  return {
    a,
    b,
    preview,
    clock,
    unmount: view.unmount,
    setRoom,
    setScope,
    setFollowing,
  };
}

test('the latest drag is read once per 50 ms, kept alive, then cleared once on release', () => {
  const { a, preview, clock } = setup();
  preview.show(() => {
    throw new Error('superseded path was serialized');
  });
  clock.advance(49);
  let reads = 0;
  preview.show(() => {
    reads++;
    return 'path';
  });
  expect(a.sent).toEqual([]);
  clock.advance(1);
  clock.advance(1000);
  expect(reads).toBe(1);
  expect(a.sent.map((v) => v.action)).toEqual(['path', 'path']);
  preview.show(null);
  preview.show(null);
  expect(a.sent.at(-1)).toEqual({ ...start, action: null });
  expect(a.sent).toHaveLength(3);
  expect(clock.nextDueAt()).toBeNull();
});

test('a queued gesture in one room cannot swallow the first path in the next', () => {
  const { a, b, preview, clock, setRoom } = setup();
  const first = preview.show;
  first(() => {
    throw new Error('left the first room');
  });
  clock.advance(30);
  setRoom(b);
  flush();
  preview.show(() => 'new');
  clock.advance(20);
  expect(b.sent).toEqual([]);
  clock.advance(30);
  expect(b.sent).toEqual([{ ...start, action: 'new' }]);
  first(null);
  clock.advance(1000);
  expect(b.sent.map((v) => v.action)).toEqual(['new', 'new']);
  expect(a.sent).toEqual([]);
});

test('leaving an attempt or position retires the old heartbeat even after returning', () => {
  const { a, preview, clock, setScope } = setup();
  for (const next of [
    { ...start, attemptId: 'other' },
    { ...start, positionId: 'next' },
  ]) {
    preview.show(() => 'old');
    clock.advance(50);
    setScope(next);
    flush();
    expect(clock.nextDueAt()).toBeNull();
    expect(a.sent.at(-1)).toEqual({ ...start, action: null });
    setScope(start);
    flush();
    clock.advance(1000);
    expect(a.sent.at(-1)?.action).toBeNull();
  }
});

test('foreign and delayed clears never replace a live path or extend its three-second lease', () => {
  const { preview, a, clock } = setup(true);
  a.deliver({ ...start, action: 'live' });
  flush();
  clock.advance(2000);
  a.deliver({ ...start, attemptId: 'foreign', action: 'wrong' });
  a.deliver({ ...start, positionId: 'previous', action: null });
  flush();
  expect(preview.action).toBe('live');
  clock.advance(1000);
  flush();
  expect(preview.action).toBeNull();
});

test('a follower forgets its old position and subscription, even on a quick return', () => {
  const { preview, a, b, setScope, setRoom, unmount, clock } = setup(true);
  a.deliver({ ...start, action: 'old' });
  flush();
  expect(preview.action).toBe('old');
  setScope({ ...start, positionId: 'next' });
  flush();
  setScope(start);
  flush();
  expect(preview.action).toBeNull();
  setRoom(b);
  flush();
  expect(a.listeners.size).toBe(0);
  expect(b.listeners.size).toBe(1);
  b.deliver({ ...start, action: 'current' });
  flush();
  expect(preview.action).toBe('current');
  unmount();
  expect(b.listeners.size).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
});

test('losing control cancels queued sends and suppresses callbacks after teardown', () => {
  const { a, preview, setFollowing, setRoom, clock, unmount } = setup();
  preview.show(() => {
    throw new Error('sent after losing control');
  });
  setFollowing(true);
  flush();
  expect(clock.nextDueAt()).toBeNull();
  expect(a.listeners.size).toBe(1);
  a.deliver({ ...start, action: 'leader' });
  flush();
  expect(preview.action).toBe('leader');
  setFollowing(false);
  flush();
  expect(preview.action).toBeNull();
  expect(a.listeners.size).toBe(0);
  preview.show(() => 'again');
  clock.advance(50);
  setRoom(undefined);
  flush();
  expect(clock.nextDueAt()).toBeNull();
  setRoom(a);
  flush();
  clock.advance(1000);
  expect(a.sent).toEqual([{ ...start, action: 'again' }]);
  const old = preview.show;
  old(() => 'pending');
  unmount();
  old(() => 'late');
  expect(clock.nextDueAt()).toBeNull();
});

test('a matching refresh keeps the send window, a valid heartbeat renews the lease, and release clears it', () => {
  const leader = setup();
  const follower = setup(true);
  leader.preview.show(() => 'draft');
  leader.clock.advance(20);
  leader.setScope({ ...start });
  flush();
  leader.clock.advance(30);
  expect(leader.a.sent).toEqual([{ ...start, action: 'draft' }]);
  follower.a.deliver({ ...start, action: 'draft' });
  follower.clock.advance(2500);
  follower.a.deliver({ ...start, action: 'draft' });
  follower.clock.advance(2999);
  flush();
  expect(follower.preview.action).toBe('draft');
  leader.unmount();
  expect(leader.a.sent.at(-1)).toEqual({ ...start, action: null });
  expect(leader.clock.nextDueAt()).toBeNull();
  follower.a.deliver({ ...start, action: null });
  flush();
  expect(follower.preview.action).toBeNull();
  expect(follower.clock.nextDueAt()).toBeNull();
});

// regression: connection-change-drops-the-half-drawn-path
test('a held drag keeps its port while the connection comes, goes and comes back', () => {
  const { a, preview, clock, setRoom } = setup(false, 'connecting');
  const held = preview.show;
  held(() => 'before the room');
  setRoom(a);
  flush();
  expect(preview.show).toBe(held);
  held(() => 'one');
  clock.advance(50);
  setRoom(undefined);
  flush();
  expect(preview.show).toBe(held);
  held(() => 'offline');
  setRoom(a);
  flush();
  expect(preview.show).toBe(held);
  held(() => 'two');
  clock.advance(50);
  expect(a.sent.map((v) => v.action)).toEqual(['one', 'two']);
});

test('another room, attempt or driver gets a port of its own', () => {
  const { b, preview, setRoom, setScope, setFollowing } = setup();
  const ports = [preview.show];
  for (const change of [
    () => setRoom(b),
    () => setScope({ ...start, attemptId: 'other' }),
    () => setFollowing(true),
  ]) {
    change();
    flush();
    ports.push(preview.show);
  }
  expect(new Set(ports).size).toBe(4);
});

// regression: path-preview-read-untracked-in-an-effect
test('a board that shares its path from an effect leaves Solid nothing to report', () => {
  const finish = observeSolidDiagnostics();
  const { a, preview, clock } = setup();
  const [path, setPath] = createSignal('first');
  function Board() {
    createEffect(
      () => ({ show: preview.show, next: path() }),
      ({ show, next }) => show(() => next)
    );
    return null;
  }
  render(() => <Board />);
  flush();
  setPath('second');
  flush();
  clock.advance(50);
  expect(a.sent.map((v) => v.action)).toEqual(['second']);
  finish();
});
