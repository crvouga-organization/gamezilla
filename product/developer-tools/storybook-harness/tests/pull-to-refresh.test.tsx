import { expect, mock, test } from 'bun:test';
import { CollectionScreen } from '@platform/ui-client/collection-screen';
import { ContentScreen } from '@platform/ui-client/content-screen';
import { ScreenRefreshProvider } from '@platform/ui-client/pull-to-refresh';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import { ScreenBodyScrollView } from '@platform/ui-client/screen-body-scroll-view';
import { ScreenBodyVirtualList } from '@platform/ui-client/screen-body-virtual-list';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { SpinnerProvider } from '@platform/ui-client/spinner-context';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { type UiCue, UiCueProvider } from '@platform/ui-client/theme-context';
import { ToastProvider } from '@platform/ui-client/toaster';
import { VirtualList } from '@platform/ui-client/virtual-list';
import { Directory, Page } from '@platform/ui-semantic-client/semantic-page';
import { Profile } from '@platform/ui-semantic-client/semantic-profile';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { GameLobbyScreen } from '@product/game-ui-client/game-lobby';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import { fireEvent, screen } from '@solidjs/testing-library';
import { cssOf, mustQuery, renderUi } from './render';

type PullOptions = {
  readonly startX?: number;
  readonly startY?: number;
  readonly deltaX?: number;
  readonly pointerType?: string;
  readonly cancel?: boolean;
};

function touchPointer(x: number, y: number, pointerType = 'touch') {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType,
    button: 0,
    isPrimary: true,
  };
}

function pullDown(
  target: Element,
  distanceY: number,
  options?: PullOptions
): void {
  const startX = options?.startX ?? 160;
  const startY = options?.startY ?? 100;
  const deltaX = options?.deltaX ?? 0;
  const pointerType = options?.pointerType ?? 'touch';
  fireEvent.pointerDown(target, touchPointer(startX, startY, pointerType));
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    fireEvent.pointerMove(
      target,
      touchPointer(
        startX + deltaX * fraction,
        startY + distanceY * fraction,
        pointerType
      )
    );
  }
  const end = touchPointer(startX + deltaX, startY + distanceY, pointerType);
  if (options?.cancel === true) {
    fireEvent.pointerCancel(target, end);
    return;
  }
  fireEvent.pointerUp(target, end);
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

function expectSpinningActivityMark(spinner: Element): void {
  expect(spinner).toHaveAttribute('data-spinning', 'true');
  expect(spinner.querySelector('svg')).toHaveAttribute(
    'data-activity-motion',
    ''
  );
  expect(spinner.className).not.toContain('loadingReveal');
}

function expectRestingContent(content: Element): void {
  expect(
    document.querySelector('[data-component="PullToRefreshIndicator"]')
  ).toBeNull();
  expect(cssOf(content)).not.toContain('translate3d');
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
      <SpinnerProvider>
        <UiCueProvider value={(cue) => cues.push(cue)}>
          <ScrollView onRefresh={onRefresh}>
            <div>{'Row 1'}</div>
            <div>{'Row 2'}</div>
          </ScrollView>
        </UiCueProvider>
      </SpinnerProvider>
    ),
    { width: 390, height: 844 }
  );

  const scroller = mustQuery('[data-component="ScrollView"]');
  const content = mustQuery('[data-component="ScrollViewContent"]');
  expectRestingContent(content);

  fireEvent.pointerDown(scroller, touchPointer(160, 100));
  fireEvent.pointerMove(scroller, touchPointer(160, 140));
  expect(content).toHaveAttribute('data-pulling');
  expect(cssOf(content)).toContain('translate3d(0px,');
  expect(
    mustQuery('[data-component="PullToRefreshIndicator"]')
  ).toHaveAttribute('data-armed', 'false');

  fireEvent.pointerMove(scroller, touchPointer(160, 260));
  expect(
    mustQuery('[data-component="PullToRefreshIndicator"]')
  ).toHaveAttribute('data-armed', 'true');
  expect(cues).toContain('tick');

  clock.advance(300);
  fireEvent.pointerUp(scroller, touchPointer(160, 260));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(cues).toContain('retry');
  expect(content).toHaveAttribute('data-pull-refreshing');
  expectSpinningActivityMark(
    mustQuery('[data-component="PullToRefreshSpinner"]')
  );
  expect(
    screen.getByRole('status', { name: 'Refreshing…' })
  ).toBeInTheDocument();

  const dial = mustQuery('[data-component="PullToRefreshSpinner"] svg');
  expect(cssOf(dial)).toContain('animation-delay:-300ms');
  finishRefresh?.();
  clock.advance(850);
  await flushMicrotasks();
  expect(content).toHaveAttribute('data-pull-settling');
  expect(mustQuery('[data-spinning="true"]')).toBeInTheDocument();

  clock.advance(200);
  await flushMicrotasks();
  expectRestingContent(content);
});

test('ScrollView spins for the full minimum duration even when onRefresh resolves immediately', async () => {
  const onRefresh = mock(() => Promise.resolve());
  const { clock } = renderUi(
    () => (
      <ScrollView onRefresh={onRefresh}>
        <div>{'Instant row'}</div>
      </ScrollView>
    ),
    { width: 390, height: 844 }
  );

  const scroller = mustQuery('[data-component="ScrollView"]');
  const content = mustQuery('[data-component="ScrollViewContent"]');
  pullDown(scroller, 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content).toHaveAttribute('data-pull-refreshing');

  clock.advance(500);
  await flushMicrotasks();
  expect(content).toHaveAttribute('data-pull-refreshing');
  expect(mustQuery('[data-component="PullToRefreshSpinner"]')).toHaveAttribute(
    'data-spinning',
    'true'
  );

  clock.advance(350);
  await flushMicrotasks();
  expect(content).toHaveAttribute('data-pull-settling');

  clock.advance(200);
  await flushMicrotasks();
  expect(
    document.querySelector('[data-component="PullToRefreshIndicator"]')
  ).toBeNull();
});

test('ScrollView ignores short pulls, scrolled lists, horizontal swipes, and interactive inputs', () => {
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

  const scroller = mustQuery('[data-component="ScrollView"]');
  if (!(scroller instanceof HTMLElement)) {
    throw new Error('Expected HTMLElement scroller');
  }
  pullDown(scroller, 35);
  clock.advance(200);
  pullDown(scroller, 40, { deltaX: 180 });
  pullDown(scroller, -180);
  pullDown(screen.getByTestId('text-field'), 180);
  pullDown(mustQuery('[data-game-board]'), 180);
  expect(onRefresh).not.toHaveBeenCalled();

  scroller.scrollTop = 40;
  pullDown(screen.getByTestId('row'), 180);
  expect(onRefresh).not.toHaveBeenCalled();

  scroller.scrollTop = 0;
  pullDown(screen.getByTestId('row'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('ScrollView ignores pulls starting on buttons, links, or switches', () => {
  const onRefresh = mock(() => Promise.resolve());
  renderUi(
    () => (
      <ScrollView onRefresh={onRefresh}>
        <button type="button" data-testid="ptr-button">
          {'Open'}
        </button>
        <a href="#top" data-testid="ptr-link">
          {'Top'}
        </a>
        <div role="switch" aria-checked="false" data-testid="ptr-switch">
          {'Toggle'}
        </div>
      </ScrollView>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('ptr-button'), 180);
  pullDown(screen.getByTestId('ptr-link'), 180);
  pullDown(screen.getByTestId('ptr-switch'), 180);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('rejected onRefresh settles back to idle and reports a failure toast instead of staying stuck', async () => {
  const onRefresh = mock(() => Promise.reject(new Error('network down')));
  const { clock } = renderUi(
    () => (
      <ToastProvider>
        <ScrollView onRefresh={onRefresh}>
          <div>{'Content'}</div>
        </ScrollView>
      </ToastProvider>
    ),
    { width: 390, height: 844 }
  );

  pullDown(mustQuery('[data-component="ScrollView"]'), 180);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  clock.advance(850);
  await flushMicrotasks();
  expect(
    screen.getByText('Couldn’t refresh. Pull again to retry.')
  ).toBeInTheDocument();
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
  pullDown(screen.getByTestId('list-item'), 180);
  expect(onRefreshList).toHaveBeenCalledTimes(1);
  first.unmount();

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

test('Semantic Directory and Profile pull to refresh via ScreenRefreshProvider', () => {
  const ambient = mock(() => Promise.resolve());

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
});

test('Semantic Page respects purpose policy and explicit opt-outs', () => {
  const ambient = mock(() => Promise.resolve());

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
  expect(ambient).not.toHaveBeenCalled();
  editor.unmount();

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
  expect(ambient).not.toHaveBeenCalled();
  optedOut.unmount();
});

test('Semantic Activity respects purpose policy', () => {
  const ambient = mock(() => Promise.resolve());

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
  expect(ambient).toHaveBeenCalledTimes(1);
  cat.unmount();

  const task = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
        <Activity
          route="game-settings"
          purpose="task"
          title="Settings"
          decision={null}
        >
          <div data-testid="task-body">{'Options'}</div>
        </Activity>
      </ScreenRefreshProvider>
    ),
    { width: 390, height: 844 }
  );
  pullDown(screen.getByTestId('task-body'), 180);
  expect(ambient).toHaveBeenCalledTimes(1);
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

  pullDown(screen.getByTestId('sheet-item'), 180);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});
