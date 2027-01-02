import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { preloadFloatingMenu } from '@platform/ui-client/floating-menu-deferred';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import {
  SpaceActionBar,
  SpaceInGameTemplate,
  spaceActionBarSplit,
} from '@product/space-ui-client/space-in-game-template';
import { SpacePeopleRow } from '@product/space-ui-client/space-people-row';
import { SPACE_PERSON_CAPABILITIES } from '@product/space-ui-client/space-person-actions';
import { SpacePeople } from '@product/space-ui-client/space-person-menu/space-people';
import { SpaceSetupTemplate } from '@product/space-ui-client/space-setup-template';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import { SpaceStageTemplate } from '@product/space-ui-client/space-stage-template';
import type {
  SpaceGame,
  SpaceGameAction,
  SpaceGamePlay,
  SpacePerson,
  SpaceViewerCan,
} from '@product/space-ui-client/space-types';
import {
  Gather,
  SpaceHomeDeck,
  SpaceVisit,
} from '@product/space-ui-client/visit';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, flush, Loading, Show } from 'solid-js';
import { renderUi } from './render';

// Menus open in the same turn as the press; load their panel first.
beforeAll(preloadFloatingMenu);

function renderSpace(ui: () => JSX.Element) {
  return renderUi(() => <SurfaceStackProvider>{ui()}</SurfaceStackProvider>);
}

const GUEST: SpaceViewerCan = {
  chooseGame: false,
  setUpGame: false,
  managePeople: false,
};
const HOST: SpaceViewerCan = {
  chooseGame: true,
  setUpGame: true,
  managePeople: true,
};
const ME: SpacePerson = { id: 'me', kind: 'person', name: 'ana', you: true };
const OTHER: SpacePerson = { id: 'bob', kind: 'person', name: 'bob' };

const action = (id: string, testId?: string): SpaceGameAction => ({
  id,
  label: id,
  testId,
  onPress: () => {},
});

const CHROME = {
  spaceName: "bob's space",
  onBack: () => {},
  onMembers: () => {},
  onMinimize: () => {},
  onPersonAction: () => {},
};

const GAME: SpaceGame & { play: SpaceGamePlay } = {
  key: 'g',
  name: 'Any Game',
  tagline: 'Any line',
  players: { counts: [2], bots: false },
  setup: { settings: [] },
  play: {
    status: 'Your move',
    board: <div data-testid="board" />,
    actions: [action('play')],
  },
};

describe('SpaceShell slots', () => {
  test('test ids, the back label, the notice and the space controls', () => {
    const settings = mock();
    const people = mock();
    const onLeave = mock();
    renderSpace(() => (
      <SpaceShell
        {...CHROME}
        onLeave={onLeave}
        backLabel="Back to Chess"
        title="Chess"
        onMembers={people}
        onSettings={settings}
        notice={<p data-testid="notice">{'The host is offline'}</p>}
        testIds={{
          back: 'b',
          title: 't',
          people: 'p',
          settings: 'r',
          leave: 'l',
        }}
      >
        <p>{'stage'}</p>
      </SpaceShell>
    ));
    expect(screen.getByTestId('b').getAttribute('aria-label')).toBe(
      'Back to Chess'
    );
    expect(screen.getByTestId('t').textContent).toBe('Chess');
    expect(
      screen.getByTestId('p').closest('[data-space-row="tools"]')
    ).not.toBeNull();
    fireEvent.click(screen.getByTestId('p'));
    expect(people).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('notice')).toBeDefined();
    fireEvent.click(screen.getByTestId('r'));
    expect(settings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('l'));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  test('back names its default destination and Minimize is always available', () => {
    renderSpace(() => (
      <SpaceShell {...CHROME}>
        <p>{'stage'}</p>
      </SpaceShell>
    ));
    expect(
      screen.getByRole('button', { name: 'Back to spaces' })
    ).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Minimize space' })
    ).toBeDefined();
    expect(document.querySelector('[data-component="SpaceNotice"]')).toBeNull();
  });
});

describe('SpaceActionBar overflow', () => {
  test('past three actions, the third control is More', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => action(id, `t-${id}`));
    expect(spaceActionBarSplit(many).shown.map((a) => a.id)).toEqual([
      'a',
      'b',
    ]);
    expect(spaceActionBarSplit(many.slice(0, 3)).more).toEqual([]);
    renderSpace(() => <SpaceActionBar actions={many} moreTestId="more" />);
    expect(
      document.querySelectorAll('[data-component="SpaceActionBar"] button')
    ).toHaveLength(3);
    fireEvent.click(screen.getByTestId('more'));
    expect(screen.getByTestId('t-d')).toBeDefined();
  });
});

describe('SpaceInGameTemplate slots', () => {
  test('a result replaces the status and actions', () => {
    renderSpace(() => (
      <SpaceInGameTemplate
        {...CHROME}
        game={GAME}
        can={GUEST}
        people={[ME, OTHER]}
        result={{ status: 'You won', actions: [action('rematch', 'again')] }}
        aside={{ label: 'Moves', content: () => <p>{'1. e4'}</p> }}
      />
    ));
    expect(screen.getByRole('heading', { name: 'You won' })).toBeDefined();
    expect(screen.getByTestId('again')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'play' })).toBeNull();
    expect(screen.queryByText('1. e4')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Moves' }));
    expect(screen.getByText('1. e4')).toBeDefined();
  });
});

describe('SpaceSetupTemplate slots', () => {
  test('a watching viewer gets no ready toggle; the board shows', () => {
    renderSpace(() => (
      <SpaceSetupTemplate
        {...CHROME}
        game={GAME}
        can={GUEST}
        hostName="bob"
        people={[{ ...OTHER, host: true }]}
        watchers={[ME]}
        readyNote="You are watching this game."
        board={<div data-testid="fleet" />}
      />
    ));
    expect(screen.getByTestId('fleet')).toBeDefined();
    expect(screen.queryByRole('button', { name: "I'm ready" })).toBeNull();
    expect(screen.getByText('You are watching this game.')).toBeDefined();
  });
});

describe('SpaceStageTemplate', () => {
  test('a page in the stage under the space, with no row of people', () => {
    renderSpace(() => (
      <SpaceStageTemplate {...CHROME}>
        <p>{'History'}</p>
      </SpaceStageTemplate>
    ));
    expect(screen.getByText('History')).toBeDefined();
    expect(
      document
        .querySelector('[data-space-row="stage"]')
        ?.getAttribute('data-scroll')
    ).toBe('scroll');
    expect(document.querySelectorAll('[data-person]')).toHaveLength(0);
    expect(document.querySelector('[data-space-row="people"]')).toBeNull();
  });
});

describe('SpaceHomeDeck stage scroll mode', () => {
  // regression: space-home-scroll-stage-leaked-into-game
  test('leaving Space Home inside SpaceHomeDeck releases its scroll stage back to fixed', () => {
    const [atHome, setAtHome] = createSignal(true);
    const visit = { ...CHROME, title: 'Quoridor', hostName: 'bob' };
    renderSpace(() => (
      <SpaceVisit visit={visit} notice={null}>
        <SpaceHomeDeck
          showingHome={atHome}
          home={() => (
            <Gather
              visit={visit}
              notice={null}
              roleKnown
              offer={null}
              permissions={HOST}
              modes={[]}
              choose={() => {}}
              references={{
                waiting: 'space-waiting',
                modes: 'space-modes',
                loading: 'space-loading',
              }}
            />
          )}
        >
          <Show when={!atHome()}>
            <div data-testid="game-stage" />
          </Show>
        </SpaceHomeDeck>
      </SpaceVisit>
    ));
    const scrollMode = () =>
      document
        .querySelector('[data-space-row="stage"]')
        ?.getAttribute('data-scroll');

    expect(scrollMode()).toBe('scroll');
    setAtHome(false);
    flush();
    expect(scrollMode()).toBe('fixed');
    setAtHome(true);
    flush();
    expect(scrollMode()).toBe('scroll');
    setAtHome(false);
    flush();
    expect(scrollMode()).toBe('fixed');
  });
});

describe('Gather', () => {
  // regression: tile-press-loses-preload
  test('pressing a mode while the viewer’s role is being read again still prepares it', async () => {
    const [reading, setReading] = createSignal<Promise<SpaceViewerCan>>(
      Promise.resolve(HOST)
    );
    const prepare = mock();
    const choose = mock();
    const visit = { ...CHROME, title: 'Quoridor', hostName: 'bob' };
    function Space() {
      const can = createMemo(() => reading());
      return (
        <Loading fallback={null}>
          <Gather
            visit={visit}
            notice={null}
            roleKnown
            offer={null}
            permissions={can()}
            modes={[
              {
                key: 'vs-bot',
                group: 'play',
                subject: 'automation',
                title: 'Play a bot',
                testId: 'vs-bot',
              },
            ]}
            prepare={prepare}
            choose={choose}
            references={{
              waiting: 'space-waiting',
              modes: 'space-modes',
              loading: 'space-loading',
            }}
          />
        </Loading>
      );
    }
    renderSpace(() => <Space />);
    const tile = await screen.findByTestId('vs-bot');
    setReading(new Promise<SpaceViewerCan>(() => {}));
    flush();
    fireEvent.pointerDown(tile);
    expect(prepare).toHaveBeenCalledWith('vs-bot');
  });
});

describe('SpacePeopleRow art and test ids', () => {
  test('avatar art, a test id and a remote player', () => {
    renderSpace(() => (
      <SpacePeopleRow
        people={[
          { ...OTHER, svg: '<svg data-art="bob"></svg>', testId: 'cell-bob' },
          { id: 'far', kind: 'remote', name: 'cy' },
        ]}
        phase="inGame"
        onPerson={() => {}}
      />
    ));
    expect(
      screen.getByTestId('cell-bob').querySelector('img')?.getAttribute('src')
    ).toStartWith('data:image/svg+xml');
    expect(screen.getByRole('button', { name: 'cy, Opponent' })).toBeDefined();
  });
});

describe('SpacePeople', () => {
  test('pressing a person opens their actions as a menu against the avatar', () => {
    const onPersonAction = mock();
    renderSpace(() => (
      <SpacePeople
        people={[ME, OTHER]}
        can={HOST}
        phase="choosing"
        capabilities={SPACE_PERSON_CAPABILITIES}
        onPersonAction={onPersonAction}
      />
    ));
    const cell = screen.getByRole('button', { name: 'B bob, Guest' });
    expect(cell.getAttribute('aria-haspopup')).toBe('menu');
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(cell);
    expect(cell.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', { name: 'bob' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    const remove = screen.getByRole('menuitem', { name: 'Remove from space' });
    fireEvent.click(remove);
    expect(onPersonAction).toHaveBeenCalledWith('bob', 'removeFromSpace');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(cell.getAttribute('aria-expanded')).toBe('false');
  });
});
