import { expect } from 'bun:test';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import {
  expectMultiplayerLoss,
  expectMultiplayerWin,
  expectSharedMultiplayerGame,
  joinMultiplayerSearch,
  openWithE4AndE5,
  resignMultiplayerJourney,
} from '@product/app-shell-harness/multiplayer-journey';
import { takeSpaceControlIfNeeded } from '@product/app-shell-harness/space-gestures';
import {
  openPuzzleFeedSettings,
  raisePuzzleFeedOffset,
  readFeedOffsetValue,
  savePuzzleFeedSettings,
} from '@product/game-session-harness/puzzle-feed';
import {
  isPuzzleAttemptRated,
  readPuzzleOnBoard,
} from '@product/game-session-harness/puzzle-probe';
import { leavePuzzleForGameChoices } from '@product/game-session-harness/puzzle-screen';
import { leaveGamePuzzleStats } from '@product/game-session-harness/puzzle-stats-records';
import { returnToOwnSpace } from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import { pressBackUntilVisible } from '@product/test-world-harness/driver-gestures';
import {
  backToTabs,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import {
  expectBlackWinsByResignation,
  resignGameSession,
} from './game-session-journey';
import { chess, type Device, device, newSpace } from './journey-app';
import { reporting } from './journey-interruption-return';
import { find, multiplayer, openPuzzles, solving } from './journey-play';
import { history } from './journey-puzzle-return';
import type { Transition } from './journey-route';
import { via } from './journey-route';
import { bot } from './journey-session-return';
export function transition(steps: Transition[], name: string): Transition {
  const matching = steps.filter((t) => t[0] === name);
  if (matching.length !== 1 || !matching[0])
    throw new Error('Expected one transition for ' + name);
  return matching[0];
}
function back(
  d: Device,
  place: 'history' | 'puzzles' | 'session'
): Transition[] {
  const w = d.w;
  return [
    via('Opens Spaces', 'App: Spaces', async () => {
      if (place === 'history') await w.s.apply(leaveGamePuzzleStats, d.id);
      else if (place === 'puzzles')
        await w.s.apply(leavePuzzleForGameChoices, d.id);
      else if (await d.ui.get('game-result-close').isVisible())
        await d.hit('game-result-close');
      await pressBackUntilVisible(d.ui, H.gameMenu('chess'), JOURNEY_WAIT_MS);
      await w.s.apply(backToTabs, d.id);
      await d.tab(H.tabSpaces);
      await d.see(H.spaceStart);
    }),
    via(
      'Returns to a hosted open space',
      'Spaces: Hosting a space',
      async () => {
        await w.s.apply(returnToOwnSpace, d.id);
        await d.see(H.spaceClose);
      }
    ),
    chess(d),
  ];
}
function editFeed(d: Device): Transition[] {
  const w = d.w;
  return [
    openPuzzles(d),
    via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
      await solving(d);
    }),
    via('Opens puzzle feed choices', 'App: Puzzle Feed', async () => {
      await w.s.apply(openPuzzleFeedSettings, d.id);
      await d.see(H.puzzleFeedOffsetIncrease);
    }),
    via(
      'Edits the feed with permission',
      'Puzzle Feed: Editing the feed',
      async () => {
        await w.s.apply(raisePuzzleFeedOffset, d.id, 1);
        expect(await readFeedOffsetValue(d.s, d.id)).toBe(50);
      }
    ),
    via(
      'Saves permitted feed choices online',
      'Puzzle Feed: Feed saved',
      async () => {
        await w.s.apply(savePuzzleFeedSettings, d.id);
        await d.hidden(H.puzzleFeedOffsetIncrease);
      }
    ),
    via(
      'Returns to puzzles after saving the feed',
      'App: Puzzles',
      async () => {
        await d.see(H.puzzleFeedPlayScreen);
      }
    ),
    via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
      await solving(d);
    }),
  ];
}
function practice(d: Device, solved: () => string): Transition[] {
  const w = d.w;
  return [
    via('Opens a shared puzzle link', 'App: Puzzle links', async () => {
      await w.journey.openLink('/chess/puzzle/' + solved());
      await takeSpaceControlIfNeeded(d.ui);
      await d.see(H.puzzleFeedBoardFrame);
    }),
    via(
      'The linked puzzle opens for practice',
      'Puzzle Links: Practice linked puzzle',
      async () => {
        expect(await isPuzzleAttemptRated(d.s, d.id)).toBe(false);
        expect(await readPuzzleOnBoard(d.s, d.id)).toBe(solved());
      }
    ),
    via('Practices the linked puzzle', 'Puzzles: Solving', async () => {
      expect(await solving(d)).toBe(solved());
    }),
  ];
}
async function puzzles(d: Device): Promise<Transition[]> {
  const original = (await history(d.w)).steps;
  let id = '';
  return [
    ...newSpace(d),
    chess(d),
    openPuzzles(d),
    via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
      await transition(original, 'The puzzle becomes ready')[2]();
      id = await solving(d);
    }),
    transition(original, 'Solves the puzzle'),
    transition(original, 'Opens the puzzle’s history'),
    transition(original, 'Opens a recorded puzzle attempt'),
    transition(original, 'Returns to puzzle results'),
    ...back(d, 'history'),
    ...editFeed(d),
    ...back(d, 'puzzles'),
    ...practice(d, () => id),
  ];
}
async function games(d: Device): Promise<Transition[]> {
  const w = d.w;
  const single = (await bot(w)).steps;
  return [
    ...back(d, 'puzzles'),
    transition(single, 'Opens a Game Session'),
    transition(single, 'The host creates a Game Session'),
    transition(single, 'Assigns a permitted person or bot to a side'),
    transition(single, 'A participant confirms readiness'),
    transition(
      single,
      'Both sides are filled and every person is ready for the current choices'
    ),
    transition(single, 'The creator starts the agreed game'),
    via(
      'A participant resigns the Game Session',
      'Game Session: Finished',
      async () => {
        await resignGameSession(d.ui);
        await expectBlackWinsByResignation(d.ui);
      }
    ),
    ...back(d, 'session'),
    multiplayer(d),
    via(
      'Finds an opponent with an account online',
      'Multiplayer: Finding an opponent',
      async () => {
        await find(d);
      }
    ),
    via('MatchFormed', 'Multiplayer: Playing multiplayer', async () => {
      await w.journey.openPeer('signed-in');
      await w.journey.actAsGuest(
        'find a five-minute game',
        joinMultiplayerSearch('5+0')
      );
      await expectSharedMultiplayerGame(w.journey, JOURNEY_WAIT_MS);
    }),
    via('A multiplayer player resigns', 'Multiplayer: Won result', async () => {
      await openWithE4AndE5(w.journey);
      await w.journey.actAsGuest('resign', resignMultiplayerJourney);
      await expectMultiplayerWin(d.ui);
      await w.journey.actAsGuest('see defeat', expectMultiplayerLoss);
    }),
  ];
}
async function connection(d: Device): Promise<Transition[]> {
  const w = d.w;
  const { steps, delivered } = await reporting(w, true);
  const shell = async () => {
    const current = await device(w);
    await w.s.apply(backToTabs, d.id);
    await current.tab(H.tabSpaces);
    await current.see(H.spaceStart);
    return current;
  };
  return [
    ...steps,
    via('The team has the bug report', 'Bug report: Sent', async () => {
      await delivered();
    }),
    via(
      'Opens a returning device offline',
      'Connection: Saved app offline',
      async () => {
        await w.journey.offline();
        await w.journey.reopen();
        const saved = await shell();
        expect(saved.s.actors.get(d.id)?.network.isOffline()).toBe(true);
        await saved.see(H.statusConnectionMissing);
      }
    ),
    via('Connection returns', 'App: Spaces', async () => {
      await w.journey.online();
      const current = await shell();
      expect(current.s.actors.get(d.id)?.network.isOffline()).toBe(false);
      await current.hidden(H.statusConnectionMissing);
    }),
    via('Opens Settings', 'App: Settings', async () => {
      await w.s.apply(openSettings, d.id);
      await (await device(w)).see(H.settingsBilling);
    }),
  ];
}
export async function playAndReport(d: Device): Promise<Transition[]> {
  return [...(await puzzles(d)), ...(await games(d)), ...(await connection(d))];
}
