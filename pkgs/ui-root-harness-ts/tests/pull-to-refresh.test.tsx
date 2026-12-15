import { expect, mock, test } from 'bun:test';
import { GameLobbyScreen } from '@pkgs/game-ui-client-ts/game-lobby';
import { SpaceShell } from '@pkgs/space-ui-client-ts/space-shell';
import { CollectionScreen } from '@pkgs/ui-root-client-ts/collection-screen';
import { ContentScreen } from '@pkgs/ui-root-client-ts/content-screen';
import { ScreenRefreshProvider } from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { ResponsiveSurface } from '@pkgs/ui-root-client-ts/responsive-surface';
import { ScreenBodyScrollView } from '@pkgs/ui-root-client-ts/screen-body-scroll-view';
import { ScreenBodyVirtualList } from '@pkgs/ui-root-client-ts/screen-body-virtual-list';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import {
  type UiCue,
  UiCueProvider,
} from '@pkgs/ui-root-client-ts/theme-context';
import { VirtualList } from '@pkgs/ui-root-client-ts/virtual-list';
import { Directory, Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Profile } from '@pkgs/ui-semantic-client-ts/semantic-profile';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { fireEvent, screen } from '@solidjs/testing-library';
import { cssOf, mustQuery, renderUi } from './render';

function pullDown(
  target: Element,
  distanceY: number,
  options?: {
    readonly startX?: number;
    readonly startY?: number;
    readonly deltaX?: number;
    readonly pointerType?: string;
    readonly cancel?: boolean;
  }
): void {
  const startX = options?.startX ?? 160;
  const startY = options?.startY ?? 100;
  const deltaX = options?.deltaX ?? 0;
  const pointerType = options?.pointerType ?? 'touch';
  fireEvent.pointerDown(target, {
    clientX: startX,
    clientY: startY,
    pointerId: 1,
    pointerType,
    button: 0,
    isPrimary: true,
  });
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    fireEvent.pointerMove(target, {
      clientX: startX + deltaX * fraction,
      clientY: startY + distanceY * fraction,
      pointerId: 1,
      pointerType,
      isPrimary: true,
    });
  }
  if (options?.cancel === true) {
    fireEvent.pointerCancel(target, {
      clientX: startX + deltaX,
      clientY: startY + distanceY,
      pointerId: 1,
      pointerType,
      isPrimary: true,
    });
    return;
  }
  fireEvent.pointerUp(target, {
    clientX: startX + deltaX,
    clientY: startY + distanceY,
    pointerId: 1,
    pointerType,
    isPrimary: true,
  });
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

test('ScrollView pulls down, triggers onRefresh with cues, shows spinner, and settles cleanly', async () => {
  const cues: UiCue[] = [];
  let finishRefresh: (() => void) | undefined;
  const onRefresh = mock(
    () =>
      new Promise<void>((resolve) => {
        finishRefresh = resolve;
      })
  );

  const { clock } = renderUi(
    () => (
      <UiCueProvider value={(cue) => cues.push(cue)}>
        <ScrollView onRefresh={onRefresh}>
          <div>{'Row 1'}</div>
          <div>{'Row 2'}</div>
        </ScrollView>
      </UiCueProvider>
    ),
    { width: 390, height: 844 }
  );

  const scroller = mustQuery('[data-component="ScrollView"]');
  const content = mustQuery('[data-component="ScrollViewContent"]');

  // Resting DOM has no indicator and no transform.
  expect(
    document.querySelector('[data-component="PullToRefreshIndicator"]')
  ).toBeNull();
  expect(cssOf(content)).not.toContain('translate3d');

  // Drag past threshold.
  fireEvent.pointerDown(scroller, {
    clientX: 160,
    clientY: 100,
    pointerId: 1,
    pointerType: 'touch',
    button: 0,
    isPrimary: true,
  });
  fireEvent.pointerMove(scroller, {
    clientX: 160,
    clientY: 140,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
  });
  expect(content).toHaveAttribute('data-pulling');
  expect(cssOf(content)).toContain('translate3d(0px,');
  expect(
    mustQuery('[data-component="PullToRefreshIndicator"]')
  ).toHaveAttribute('data-armed', 'false');

  fireEvent.pointerMove(scroller, {
    clientX: 160,
    clientY: 260,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
  });
  expect(
    mustQuery('[data-component="PullToRefreshIndicator"]')
  ).toHaveAttribute('data-armed', 'true');
  expect(cues).toContain('tick');

  // Release triggers refresh and switches indicator to Spinner.
  fireEvent.pointerUp(scroller, {
    clientX: 160,
    clientY: 260,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
  });
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(cues).toContain('retry');
  expect(content).toHaveAttribute('data-pull-refreshing');
  expect(
    mustQuery('[data-component="PullToRefreshSpinner"]')
  ).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Refreshing…' })).toBeInTheDocument();

  // Resolve refresh and advance past minimum display + settle duration.
  finishRefresh?.();
  clock.advance(400);
  await flushMicrotasks();
  expect(content).toHaveAttribute('data-pull-settling');

  clock.advance(200);
  await flushMicrotasks();
  expect(
    document.querySelector('[data-component="PullToRefreshIndicator"]')
  ).toBeNull();
  expect(cssOf(content)).not.toContain('translate3d');
});

test('ScrollView ignores short pulls, scrolled lists, horizontal swipes, and interactive inputs', async () => {
  const onRefresh = mock(() => Promise.resolve());
  const { clock } = renderUi(
    () => (
      <ScrollView onRefresh={onRefresh}>
        <input data-testid="text-field" />
        <div data-game-board="">{'Board'}</div>
        <div data-testid="row">{'Item'}</div>
      </ScrollView>
    ),
    { width: 390, height: 844 }
  );

  const scroller = mustQuery('[data-component="ScrollView"]') as HTMLDivElement;

  // Short pull below threshold does not refresh.
  pullDown(scroller, 35);
  clock.advance(200);
  expect(onRefresh).not.toHaveBeenCalled();

  // Horizontal swipe does not refresh.
  pullDown(scroller, 40, { deltaX: 180 });
  expect(onRefresh).not.toHaveBeenCalled();

  // Upward drag does not refresh.
  pullDown(scroller, -180);
  expect(onRefresh).not.toHaveBeenCalled();

  // Dragging from an input or game board does not refresh.
  pullDown(screen.getByTestId('text-field'), 180);
  pullDown(mustQuery('[data-game-board]'), 180);
  expect(onRefresh).not.toHaveBeenCalled();

  // Dragging while scrolled down does not refresh.
  scroller.scrollTop = 40;
  pullDown(screen.getByTestId('row'), 180);
  expect(onRefresh).not.toHaveBeenCalled();

  // Back at top, pulling succeeds.
  scroller.scrollTop = 0;
  pullDown(screen.getByTestId('row'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('rejected onRefresh settles back to idle instead of staying stuck', async () => {
  const onRefresh = mock(() => Promise.reject(new Error('network down')));
  const { clock } = renderUi(
    () => (
      <ScrollView onRefresh={onRefresh}>
        <div>{'Content'}</div>
      </ScrollView>
    ),
    { width: 390, height: 844 }
  );

  pullDown(mustQuery('[data-component="ScrollView"]'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  clock.advance(400);
  await flushMicrotasks();
  clock.advance(200);
  await flushMicrotasks();
  expect(
    document.querySelector('[data-component="PullToRefreshIndicator"]')
  ).toBeNull();
});

test('VirtualList supports pull-to-refresh at scrollTop 0', () => {
  const onRefresh = mock(() => Promise.resolve());
  renderUi(
    () => (
      <VirtualList
        items={['a', 'b', 'c']}
        keyExtractor={(item) => item}
        renderItem={(item) => <div>{item}</div>}
        fixedViewport={{ width: 390, height: 600 }}
        onRefresh={onRefresh}
      />
    ),
    { width: 390, height: 844 }
  );

  pullDown(mustQuery('[data-component="VirtualList"]'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('CollectionScreen delegates refresh to inner ScreenBodyScrollView and falls back to CollectionBody when empty', () => {
  const onRefreshList = mock(() => Promise.resolve());
  const first = renderUi(
    () => (
      <CollectionScreen
        screenId="friends"
        breadcrumbs={[{ name: 'Friends' }]}
        controls={<div data-testid="pinned-filter">{'Filter'}</div>}
        onRefresh={onRefreshList}
      >
        <ScreenBodyScrollView>
          <div data-testid="list-item">{'Alice'}</div>
        </ScreenBodyScrollView>
      </CollectionScreen>
    ),
    { width: 390, height: 844 }
  );

  // Pulling on the inner scroll view triggers refresh once (not duplicated by CollectionBody).
  pullDown(screen.getByTestId('list-item'), 180);
  expect(onRefreshList).toHaveBeenCalledTimes(1);
  first.unmount();

  // Empty fallback (no inner scroller) still pulls to refresh on CollectionBody.
  const onRefreshEmpty = mock(() => Promise.resolve());
  renderUi(
    () => (
      <CollectionScreen
        screenId="friends-empty"
        breadcrumbs={[{ name: 'Friends' }]}
        onRefresh={onRefreshEmpty}
      >
        <div data-testid="empty-copy">{'No friends yet'}</div>
      </CollectionScreen>
    ),
    { width: 390, height: 844 }
  );

  pullDown(screen.getByTestId('empty-copy'), 180);
  expect(onRefreshEmpty).toHaveBeenCalledTimes(1);
});

test('CollectionScreen delegates refresh to ScreenBodyVirtualList', () => {
  const onRefresh = mock(() => Promise.resolve());
  renderUi(
    () => (
      <CollectionScreen
        screenId="search"
        breadcrumbs={[{ name: 'Search' }]}
        onRefresh={onRefresh}
      >
        <ScreenBodyVirtualList
          items={['alice', 'bob']}
          keyExtractor={(item) => item}
          renderItem={(item) => <div>{item}</div>}
          fixedViewport={{ width: 390, height: 500 }}
        />
      </CollectionScreen>
    ),
    { width: 390, height: 844 }
  );

  pullDown(mustQuery('[data-component="ScreenBodyVirtualList"]'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('Semantic Directory, Profile, Page, and Activity follow pull-to-refresh policy with ScreenRefreshProvider', () => {
  const ambient = mock(() => Promise.resolve());

  // 1. Directory uses ambient refresh.
  const dir = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Directory route="spaces" trail={[{ name: 'Spaces' }]}>
          <div data-testid="spaces-empty">{'No spaces'}</div>
        </Directory>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('spaces-empty'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
  dir.unmount();

  // 2. Profile uses ambient refresh.
  const prof = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Profile
          subject="self"
          route="profile"
          trail={[{ name: 'Profile' }]}
          portrait={<div>{'Avatar'}</div>}
          identity={<div>{'Alice'}</div>}
          actions={<div>{'Edit'}</div>}
        >
          <div data-testid="profile-body">{'Activity'}</div>
        </Profile>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('profile-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(2);
  prof.unmount();

  // 3. Page purpose="editor" does NOT pull to refresh.
  const editor = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Page purpose="editor" route="profile-edit" trail={[{ name: 'Edit' }]}>
          <div data-testid="editor-body">{'Form'}</div>
        </Page>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('editor-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(2);
  editor.unmount();

  // 4. Page purpose="settings" opts out when onRefresh={false}.
  const optedOut = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Page
          purpose="settings"
          route="about"
          onRefresh={false}
          trail={[{ name: 'About' }]}
        >
          <div data-testid="about-body">{'Version 1.0'}</div>
        </Page>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('about-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(2);
  optedOut.unmount();

  // 5. Activity purpose="catalogue" uses ambient refresh; purpose="task" does not.
  const cat = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Activity route="puzzles" purpose="catalogue" title="Puzzles">
          <div data-testid="catalogue-body">{'Packs'}</div>
        </Activity>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('catalogue-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(3);
  cat.unmount();

  const task = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Activity route="game-settings" purpose="task" title="Settings">
          <div data-testid="task-body">{'Options'}</div>
        </Activity>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('task-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(3);
  task.unmount();
});

test('SpaceShell enables pull-to-refresh on scroll stage and disables it on fixed game stage', () => {
  const ambient = mock(() => Promise.resolve());

  const home = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <SpaceShell
          spaceName="Friday Night"
          stage="scroll"
          onBack={() => undefined}
        >
          <div data-testid="space-home">{'Pick a game'}</div>
        </SpaceShell>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('space-home'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
  home.unmount();

  const game = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <SpaceShell
          spaceName="Friday Night"
          stage="fixed"
          onBack={() => undefined}
        >
          <div data-testid="game-stage">{'Active game'}</div>
        </SpaceShell>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('game-stage'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
  game.unmount();
});

test('GameLobbyScreen enables pull-to-refresh on menu lobbies and disables it on full board lobbies', () => {
  const ambient = mock(() => Promise.resolve());

  const lobby = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <GameLobbyScreen screenId="matchmaking-lobby" measure="menu">
          <div data-testid="lobby-body">{'Waiting for players'}</div>
        </GameLobbyScreen>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('lobby-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
  lobby.unmount();

  const boardLobby = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <GameLobbyScreen screenId="battleship-setup" measure="full">
          <div data-testid="board-lobby">{'Place your fleet'}</div>
        </GameLobbyScreen>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('board-lobby'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
  boardLobby.unmount();
});

test('nested refreshable scrollers claim only the innermost gesture and modals never pull the page behind', () => {
  const outer = mock(() => Promise.resolve());
  const inner = mock(() => Promise.resolve());
  const onClose = mock();

  renderUi(
    () => (
      <SurfaceStackProvider>
        <ContentScreen
          screenId="nested"
          breadcrumbs={[{ name: 'Nested' }]}
          onRefresh={outer}
        >
          <ScrollView onRefresh={inner}>
            <div data-testid="inner-item">{'Inner'}</div>
          </ScrollView>
          <ResponsiveSurface visible onClose={onClose} title="Sheet">
            <div data-testid="sheet-item">{'Sheet content'}</div>
          </ResponsiveSurface>
        </ContentScreen>
      </SurfaceStackProvider>
    ),
    { width: 390, height: 844 }
  );

  pullDown(screen.getByTestId('inner-item'), 180);
  expect(inner).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();

  // Swiping down inside the bottom sheet dismisses the sheet and never pulls outer.
  pullDown(screen.getByTestId('sheet-item'), 180);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});
