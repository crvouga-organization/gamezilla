import { present } from '@platform/assert-shared/present';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { removeFriend } from '@product/friends-harness/friends-actions';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import {
  joinViaLink,
  returnToLobby,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { cutRoomConnection } from '@product/spaces-harness/space-unreachable';
import { Handles } from '@product/test-ids-shared/handles';
import { signInWithGoogleAsAccount } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Device } from '../src/cast';
import { perform } from '../src/commands';
import { worldOf } from '../src/journey-world';
import { PLAYABLE_GAMES } from '../src/playable-games';
import type { DeviceView, SpaceView, Survey } from '../src/survey';

type Command = CatalogAction<ProductHarness>;
type Alter = (command: Command) => Command;
type Secretly = (s: ProductHarness) => Promise<void>;
type Shows = (survey: Survey) => Survey;

function innocent(
  state: number,
  steps: readonly (readonly [action: string, ...args: (string | number)[]])[]
): Scenario {
  return {
    target: 'journeys/app',
    fidelity: 'in-process',
    seed: 1,
    input: { state, game: 0 },
    network: null,
    steps: steps.map(([action, ...args]) => ({ action, args })),
    decisions: null,
  };
}

export const INNOCENT = {
  friends: innocent(3, [
    ['signIn', 'carol', 'carol'],
    ['askToBeFriends', 'carol', 'alice'],
    ['acceptRequest', 'alice', 'carol'],
    ['searchFor', 'carol', 'alice'],
    ['signOut', 'bob'],
  ]),
  space: innocent(2, [
    ['joinSpace', 'carol', 0],
    ['leaveSpace', 'bob'],
  ]),
  game: innocent(4, [
    ['makeMove', 'alice'],
    ['loseRoomConnection', 'bob'],
    ['resign', 'bob'],
    ['connectionRecovers', 'bob'],
  ]),
  devices: innocent(3, [
    ['startSpace', 'alice'],
    ['signIn', 'tablet', 'alice'],
    ['returnToSpace', 'tablet', 0],
  ]),
  puzzles: innocent(2, [
    ['openPuzzles', 'alice', 0],
    ['moveOnToNextPuzzle', 'alice'],
    ['stopSpace', 'alice'],
  ]),
  guest: innocent(0, [
    ['signIn', 'carol', 'carol'],
    ['startSpace', 'carol'],
    ['signIn', 'alice', 'alice'],
    ['signOut', 'alice'],
  ]),
  visitor: innocent(0, [
    ['signIn', 'carol', 'carol'],
    ['startSpace', 'carol'],
    ['signIn', 'alice', 'alice'],
    ['signOut', 'alice'],
    ['joinSpace', 'alice', 0],
    ['stepOutOfSpace', 'alice'],
  ]),
} as const satisfies Readonly<Record<string, Scenario>>;

function changing(name: string, change: (command: Command) => Command): Alter {
  return (command) => (command.name === name ? change(command) : command);
}

export function after(name: string, secretly: Secretly): Alter {
  return changing(name, (command) => ({
    ...command,
    act: async (s, ...args) => {
      await command.act(s, ...args);
      await secretly(s);
    },
  }));
}

function before(name: string, secretly: Secretly): Alter {
  return changing(name, (command) => ({
    ...command,
    act: async (s, ...args) => {
      await secretly(s);
      await command.act(s, ...args);
    },
  }));
}

function showing(
  device: Device,
  change: (view: DeviceView) => Partial<DeviceView>
): Shows {
  return ({ views, ...survey }) => ({
    ...survey,
    views: views.map((view) =>
      view.device === device ? { ...view, ...change(view) } : view
    ),
  });
}

function showingSpace(
  device: Device,
  change: (space: SpaceView) => Partial<SpaceView>
): Shows {
  return showing(device, ({ space }) => ({
    space: space === null ? null : { ...space, ...change(space) },
  }));
}

function showingSpaceEverywhere(change: Partial<SpaceView>): Shows {
  return ({ views, ...survey }) => ({
    ...survey,
    views: views.map(({ space, ...view }) => ({
      ...view,
      space: space === null ? null : { ...space, ...change },
    })),
  });
}

type CurrentGame = NonNullable<NonNullable<SpaceView['game']>['current']>;

function showingGame(
  device: Device,
  change: (current: CurrentGame) => Partial<CurrentGame>
): Shows {
  return showingSpace(device, ({ game }) => {
    const current = game?.current ?? null;
    return game === null || current === null
      ? {}
      : { game: { ...game, current: { ...current, ...change(current) } } };
  });
}

type Actor = NonNullable<ReturnType<ProductHarness['actors']['get']>>;
type Part = ReturnType<Actor['ui']['get']>;

function parts(
  device: Device,
  handles: readonly string[],
  change: (part: Part, actor: Actor) => Partial<Part>
): Secretly {
  return (s) => {
    const actor = present(s.actors.get(device), device);
    const { ui } = actor;
    s.actors.set(device, {
      ...actor,
      ui: {
        ...ui,
        get: (testId) => {
          const part = ui.get(testId);
          return handles.includes(testId)
            ? { ...part, ...change(part, actor) }
            : part;
        },
      },
    });
    return Promise.resolve();
  };
}

function seenAs(
  device: Device,
  handles: readonly string[],
  visible: boolean
): Secretly {
  return parts(device, handles, (part) => ({
    isVisible: () => Promise.resolve(visible),
    expect: {
      ...part.expect,
      hidden: () => Promise.reject(new Error('it stays')),
    },
  }));
}

const MENU = [
  Handles.statusCurrentUser,
  Handles.spaceClose,
  Handles.spaceBackToSpaces,
];

export type ScreenDefect = {
  readonly name: string;
  readonly breaks: string;
  readonly during: keyof typeof INNOCENT;
  readonly shows: Shows;
};

export const SCREEN_DEFECTS: readonly ScreenDefect[] = [
  {
    name: 'forgets who is signed in',
    breaks: 'accounts.device-shows-its-account',
    during: 'friends',
    shows: showing('alice', () => ({ holder: 'guest' })),
  },
  {
    name: 'shows the account of somebody else',
    breaks: 'accounts.device-shows-its-account',
    during: 'friends',
    shows: showing('alice', () => ({ holder: 'carol' })),
  },
  {
    name: 'makes somebody a guest without telling the server',
    breaks: 'accounts.server-knows-who-is-here',
    during: 'friends',
    shows: showing('bob', () => ({ knownAs: null })),
  },
  {
    name: 'goes by another name than the one the server has',
    breaks: 'accounts.server-knows-who-is-here',
    during: 'guest',
    shows: showing('alice', () => ({ memberId: 'somebody new' })),
  },
  {
    name: 'leaves names behind for the next person on a device',
    breaks: 'accounts.guests-see-nothing-private',
    during: 'friends',
    shows: showing('bob', () => ({
      namesShown: [{ person: 'alice', as: 'a friend' }],
    })),
  },
  {
    name: 'shows a guest a friend request from the host of the space it joined',
    breaks: 'accounts.guests-see-nothing-private',
    during: 'visitor',
    shows: showing('alice', ({ namesShown }) => ({
      namesShown: namesShown.map(({ person }) => ({ person, as: 'a request' })),
    })),
  },
  {
    name: 'shows a friendship to one side only',
    breaks: 'friends.both-sides-agree',
    during: 'friends',
    shows: showing('carol', ({ ties }) => ({
      ties: ties.map((tie) =>
        tie.other === 'alice' ? { ...tie, shown: 'may ask' } : tie
      ),
    })),
  },
  {
    name: 'hides a person from somebody else in the space',
    breaks: 'spaces.viewers-agree-on-who-is-there',
    during: 'space',
    shows: showingSpace('carol', ({ count }) => ({ count: (count ?? 1) - 1 })),
  },
  {
    name: 'counts somebody who is not in the space',
    breaks: 'spaces.viewers-agree-on-who-is-there',
    during: 'space',
    shows: showingSpace('carol', ({ count }) => ({ count: (count ?? 1) + 1 })),
  },
  {
    name: 'does not say who somebody in the space is',
    breaks: 'spaces.viewers-agree-on-who-is-there',
    during: 'space',
    shows: showingSpace('carol', () => ({ known: [] })),
  },
  {
    name: 'keeps somebody inside a stopped space',
    breaks: 'spaces.stopped-for-everyone',
    during: 'puzzles',
    shows: showingSpace('bob', () => ({ screen: 'space' })),
  },
  {
    name: 'offers a visitor to stop the space',
    breaks: 'spaces.only-the-host-may-stop',
    during: 'space',
    shows: showingSpace('carol', () => ({ mayStop: true })),
  },
  {
    name: 'never offers the host to stop the space',
    breaks: 'spaces.only-the-host-may-stop',
    during: 'devices',
    shows: showingSpaceEverywhere({ mayStop: false }),
  },
  {
    name: 'lets two devices of one person act at once',
    breaks: 'spaces.one-device-acts-for-a-person',
    during: 'devices',
    shows: showingSpaceEverywhere({ control: 'controlling' }),
  },
  {
    name: 'lets no device of a person act',
    breaks: 'spaces.one-device-acts-for-a-person',
    during: 'devices',
    shows: showingSpaceEverywhere({ control: null }),
  },
  {
    name: 'takes the only device of a person for a second one',
    breaks: 'spaces.one-device-acts-for-a-person',
    during: 'space',
    shows: showingSpace('carol', () => ({ control: 'following' })),
  },
  {
    name: 'keeps the last move from the other player',
    breaks: 'games.players-see-one-game',
    during: 'game',
    shows: showingGame('bob', ({ moves }) => ({ moves: moves.slice(0, -1) })),
  },
  {
    name: 'tells the other player another result',
    breaks: 'games.players-see-one-game',
    during: 'game',
    shows: showingGame('bob', () => ({ outcome: 'draw' })),
  },
  {
    name: 'forgets a finished game with its space',
    breaks: 'games.finished-games-are-kept',
    during: 'game',
    shows: (survey) => ({ ...survey, gamesLost: ['space:game'] }),
  },
];

export type AppDefect = {
  readonly name: string;
  readonly breaks: string;
  readonly scenario: Scenario;
  readonly alter: Alter;
};

export const APP_DEFECTS: readonly AppDefect[] = [
  {
    name: 'keeps an account signed in after signing out',
    breaks: 'accounts.device-shows-its-account',
    scenario: INNOCENT.friends,
    alter: after('signOut', (s) =>
      perform(signInWithGoogleAsAccount, s, 'bob', 'bob')
    ),
  },
  {
    name: 'lists a space that the guest never joined',
    breaks: 'accounts.guests-see-nothing-private',
    scenario: INNOCENT.guest,
    alter: after('signOut', async (s) => {
      const [space] = worldOf(s).model.spaces;
      await perform(joinViaLink, s, 'alice', present(space, 'a space').link);
      await perform(returnToLobby, s, 'alice');
    }),
  },
  {
    name: 'forgets a friendship',
    breaks: 'friends.tie-follows-the-choices',
    scenario: INNOCENT.friends,
    alter: after('acceptRequest', (s) =>
      perform(removeFriend, s, 'alice', 'carol')
    ),
  },
  {
    name: 'brings people who left back in',
    breaks: 'spaces.only-members-are-inside',
    scenario: INNOCENT.space,
    alter: after('leaveSpace', async (s) => {
      const [space] = worldOf(s).model.spaces;
      await perform(joinViaLink, s, 'bob', present(space, 'a space').link);
    }),
  },
  {
    name: 'stops a space nobody stopped',
    breaks: 'spaces.stopped-for-everyone',
    scenario: INNOCENT.space,
    alter: after('leaveSpace', (s) => perform(stopSpace, s, 'alice')),
  },
  {
    name: 'leads from a stopped space to another page than Spaces',
    breaks: 'spaces.way-back-leads-to-spaces',
    scenario: INNOCENT.puzzles,
    alter: after(
      'stopSpace',
      parts('bob', [Handles.spaceStoppedBack], (_part, { openLink }) => ({
        tap: () => openLink('/profile'),
      }))
    ),
  },
  {
    name: 'moves a piece nobody touched',
    breaks: 'games.board-follows-the-moves',
    scenario: INNOCENT.game,
    alter: after('makeMove', async (s) => {
      const { id, line } = present(PLAYABLE_GAMES[0], 'a game');
      const reply = present(line[1], 'the reply');
      await perform(makeGameSessionMove, s, 'bob', id, reply);
    }),
  },
  {
    name: 'carries out a refused choice after all',
    breaks: 'games.board-follows-the-moves',
    scenario: INNOCENT.game,
    alter: after('connectionRecovers', (s) =>
      perform(attemptGameSession, s, 'bob', { operation: 'resign' })
    ),
  },
  {
    name: 'never reconnects',
    breaks: 'app.recovers-from-outages',
    scenario: INNOCENT.game,
    alter: after('connectionRecovers', (s) =>
      perform(cutRoomConnection, s, 'bob')
    ),
  },
  {
    name: 'does not react to a move',
    breaks: 'app.offered-actions-finish',
    scenario: INNOCENT.game,
    alter: before('makeMove', (s) => perform(cutRoomConnection, s, 'alice')),
  },
  {
    name: 'shows the same puzzle again',
    breaks: 'app.next-puzzle-differs',
    scenario: INNOCENT.puzzles,
    alter: changing('moveOnToNextPuzzle', (command) => ({
      ...command,
      act: () => Promise.resolve(),
    })),
  },
  {
    name: 'falls back to the fatal error screen',
    breaks: 'app.no-error-screen',
    scenario: INNOCENT.puzzles,
    alter: after(
      'openPuzzles',
      seenAs('alice', [Handles.rootErrorBoundary], true)
    ),
  },
  {
    name: 'loses its menu',
    breaks: 'app.account-menu-stays-in-reach',
    scenario: INNOCENT.puzzles,
    alter: after('openPuzzles', seenAs('alice', MENU, false)),
  },
  {
    name: 'searches forever',
    breaks: 'app.search-answers',
    scenario: INNOCENT.friends,
    alter: after('searchFor', seenAs('carol', [Handles.searchLoading], true)),
  },
];
