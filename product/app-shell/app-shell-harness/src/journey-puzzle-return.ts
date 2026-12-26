import { expect } from 'bun:test';
import { takeSpaceControlIfNeeded } from '@product/app-shell-harness/space-gestures';
import {
  playNextSolutionMove,
  playWrongPuzzleMove,
} from '@product/chess-puzzle-harness/chess-actions';
import {
  PUZZLE_MODEL_POOL_IDS,
  preparePuzzleModelPool,
} from '@product/chess-puzzle-harness/puzzle-model-pool';
import {
  readLocalPuzzleStartLedger,
  useUpPuzzleStartsToday,
} from '@product/game-session-harness/puzzle-allowance';
import {
  isFeedStepperRefused,
  lowerPuzzleFeedOffset,
  openPuzzleFeedSettings,
  raisePuzzleFeedOffset,
  readFeedOffsetValue,
  savePuzzleFeedSettings,
} from '@product/game-session-harness/puzzle-feed';
import {
  isPuzzleAttemptRated,
  readPuzzleBoardPosition,
  readPuzzleHelp,
  readPuzzleOnBoard,
  readPuzzleState,
} from '@product/game-session-harness/puzzle-probe';
import {
  openPuzzleReviewFromLog,
  readPuzzleReview,
  readPuzzleReviewPosition,
  useReviewControl,
} from '@product/game-session-harness/puzzle-review-records';
import {
  retryGamePuzzle,
  takePuzzleHint,
  takeSecondPuzzleHint,
  waitSolverMayMove,
} from '@product/game-session-harness/puzzle-screen';
import {
  openPuzzleStatsPlace,
  readGameLogRow,
  showGamePuzzleStats,
} from '@product/game-session-harness/puzzle-stats-records';
import {
  closeSpaceScreen,
  returnToOwnSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  dismissSignedIn,
  signedInToastShown,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import {
  actorEmail,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import { completeProviderSignIn } from '@product/test-world-harness/provider-walk';
import { existing } from './journey-account';
import { chess, type Device, device, newSpace } from './journey-app';
import { openPuzzles, solve, solving } from './journey-play';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

const starts = (d: Device) => readLocalPuzzleStartLedger(d.s, d.id);
const board = (d: Device) => readPuzzleBoardPosition(d.s, d.id);
function ready(d: Device, onReady: (id: string) => void): Transition {
  return [
    'The puzzle becomes ready',
    ['Puzzles: Solving'],
    async () => {
      onReady(await solving(d));
    },
  ];
}
function wrong(d: Device): Transition {
  return [
    'Plays a legal wrong move',
    ['Puzzles: Wrong move'],
    async () => {
      await d.w.s.apply(playWrongPuzzleMove, d.id);
      await d.w.s.until((s) => readPuzzleState(s, d.id), {
        pred: (v) => v === 'wrong',
        maxMs: 10000,
      });
    },
  ];
}
function hosted(d: Device): Transition {
  return [
    'Returns to a hosted open space',
    ['Spaces: Hosting a space'],
    async () => {
      await d.w.s.apply(returnToOwnSpace, d.id);
      await d.see(H.spaceStop);
    },
  ];
}
export async function savedWrong(w: AppWorld): Promise<Path> {
  const d = await device(w);
  for (const step of newSpace(d)) await step[2]();
  const link = await w.journey.spaceLink();
  await w.s.apply(closeSpaceScreen, d.id);
  let initial = '';
  return {
    steps: [
      hosted(d),
      chess(d),
      openPuzzles(d),
      ready(d, (x) => {
        initial = x;
      }),
      wrong(d),
      via('Opens Profile', 'App: Profile', async () => {
        await w.s.apply(closeSpaceScreen, d.id);
        await d.tab(H.tabProfile);
        await d.see(H.profileEdit);
      }),
      via('Opens Spaces', 'App: Spaces', async () => {
        await d.tab(H.tabSpaces);
        await d.see(H.spaceStart);
      }),
      hosted(d),
      via('Opens chess choices', 'Games: Chess choices', async () => {
        await d.see(H.chessPuzzlePlayScreen);
      }),
      via('Opens chess puzzles', 'App: Puzzles', async () => {
        await d.see(H.chessPuzzlePlayScreen);
      }),
      via(
        'The saved attempt has a wrong-move result',
        'Puzzles: Wrong move',
        async () => {
          await d.see(H.chessPuzzleActionRetry);
          expect(await readPuzzleState(d.s, d.id)).toBe('wrong');
        }
      ),
    ],
    ends: {
      'Puzzles: Wrong move': async () => {
        expect(await w.journey.spaceLink()).toBe(link);
        expect(await readPuzzleOnBoard(d.s, d.id)).toBe(initial);
        expect(await readPuzzleState(d.s, d.id)).toBe('wrong');
      },
    },
  };
}

function revealBothHints(d: Device): Transition[] {
  const w = d.w;
  return [
    via('Asks for the first hint', 'Puzzles: First hint', async () => {
      await w.s.apply(takePuzzleHint, d.id);
      expect(await readPuzzleHelp(d.s, d.id)).toBe('highlight');
    }),
    via('Asks for the second hint', 'Puzzles: Second hint', async () => {
      await w.s.apply(takeSecondPuzzleHint, d.id);
      expect(await readPuzzleHelp(d.s, d.id)).toBe('solution');
    }),
  ];
}

function openMateInTwo(d: Device): Transition {
  return via('Opens chess puzzles', 'App: Puzzles', async () => {
    await d.w.s.apply(openPuzzleFeedSettings, d.id);
    await d.hit('puzzle-more-settings');
    await d.hit('puzzle-theme-settings');
    await d.hit(H.chessPuzzleFeedThemeOption('mateIn2'));
    await d.hit('puzzle-theme-settings-close');
    await d.w.s.apply(savePuzzleFeedSettings, d.id);
    await d.see(H.chessPuzzlePlayScreen);
    expect(await isPuzzleAttemptRated(d.s, d.id)).toBe(true);
  });
}

export async function help(w: AppWorld): Promise<Path> {
  await w.s.apply(preparePuzzleModelPool);
  const d = await device(w);
  await w.s.apply(signInWithGoogle, d.id);
  let initial = '',
    fen: string | null = null;
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      openMateInTwo(d),
      ready(d, (x) => {
        initial = x;
        expect(PUZZLE_MODEL_POOL_IDS).toContain(initial);
      }),
      wrong(d),
      via('Tries the same puzzle again', 'Puzzles: Solving', async () => {
        await w.s.apply(retryGamePuzzle, d.id);
        expect(await solving(d)).toBe(initial);
      }),
      ...revealBothHints(d),
      via('Plays a correct continuation', 'Puzzles: Solving', async () => {
        await w.s.apply(playNextSolutionMove, d.id);
        await waitSolverMayMove(d.s, d.id);
        await w.s.advanceTime(1200);
        await d.see(H.chessPuzzleMovePly(2));
        fen = await board(d);
        expect(fen).toBeTruthy();
      }),
      ...reviewAndReturn(d, () => fen),
      solve(d),
    ],
    ends: {
      'Puzzles: Solved': async () => {
        expect(await readPuzzleOnBoard(d.s, d.id)).toBe(initial);
        expect(await starts(d)).toHaveLength(1);
        expect(
          await d.ui.get(H.chessPuzzleSummary).attribute('data-outcome')
        ).toBe('solved');
        await d.text(H.chessPuzzleStatusLabel, 'Failed');
      },
    },
  };
}
function reviewAndReturn(d: Device, reached: () => string | null) {
  return [
    via(
      'Reviews an earlier reached position',
      'Puzzles: Reviewing',
      async () => {
        await d.hit(H.chessPuzzleMovePly(0));
        await d.see('chess-puzzle-return-live');
        expect(await board(d)).not.toBe(reached());
      }
    ),
    via(
      'Returns to the current puzzle position',
      'Puzzles: Solving',
      async () => {
        await d.hit('chess-puzzle-return-live');
        await d.hidden('chess-puzzle-return-live');
        expect(await board(d)).toBe(reached());
      }
    ),
  ];
}

async function signInAtLimit(d: Device) {
  await d.hit(H.chessPuzzleLimit + '-action');
  await d.hit(H.authMethodGoogle);
  await completeProviderSignIn({
    s: d.s,
    ui: d.ui,
    actorId: d.id,
    answers: { provider: 'google', email: actorEmail(d.s, d.id) },
    done: () => signedInToastShown(d.ui),
  });
  await dismissSignedIn(d.ui);
  await d.hidden(H.chessPuzzleLimit);
  await d.w.s.advanceTime(1000);
  if (await d.ui.get(H.chessPuzzleStart).isVisible())
    await d.hit(H.chessPuzzleStart);
}
export async function limit(w: AppWorld): Promise<Path> {
  const d = await device(w);
  let last = '';
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      openPuzzles(d),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        last = await solving(d);
        await w.s.apply(useUpPuzzleStartsToday, d.id, 20);
        expect(await starts(d)).toHaveLength(20);
      }),
      solve(d),
      via(
        'Requests another rated puzzle past the guest allowance',
        'Puzzles: Daily allowance reached',
        async () => {
          await d.hit(H.chessPuzzleSummaryNext);
          await d.see(H.chessPuzzleLimit);
          await d.guest();
          expect(await starts(d)).toHaveLength(20);
        }
      ),
      via(
        'SignedIn',
        ['Identity: Account signed in', 'Puzzles: Opening puzzles'],
        async () => {
          await signInAtLimit(d);
        }
      ),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        await solving(d);
      }),
    ],
    ends: {
      'Identity: Account signed in': async () => {
        expect(await signedInAccountOf(d.s, d.id)).toBeTruthy();
      },
      'Puzzles: Solving': async () => {
        expect(await solving(d)).not.toBe(last);
      },
    },
  };
}
function editPuzzleDifficulty(
  d: Device,
  offset: () => ReturnType<typeof readFeedOffsetValue>
): Transition[] {
  const w = d.w;
  return [
    via('Opens puzzle feed choices', 'App: Puzzle feed', async () => {
      await w.s.apply(openPuzzleFeedSettings, d.id);
      await d.see(H.chessPuzzleFeedOffsetIncrease);
    }),
    via(
      'Edits the feed with permission',
      'Puzzle Feed: Editing the feed',
      async () => {
        await w.s.apply(raisePuzzleFeedOffset, d.id, 8);
        expect(await offset()).toBe(400);
      }
    ),
    via(
      'Raises or lowers a feed target beyond its bounds',
      'Puzzle Feed: Target boundary',
      async () => {
        expect(await isFeedStepperRefused(d.s, d.id, 'raiseOffset')).toBe(true);
        expect(await offset()).toBe(400);
      }
    ),
    via(
      'Changes the feed target within its bounds',
      'Puzzle Feed: Editing the feed',
      async () => {
        await w.s.apply(lowerPuzzleFeedOffset, d.id, 7);
        expect(await offset()).toBe(50);
      }
    ),
  ];
}

export async function feed(w: AppWorld): Promise<Path> {
  const { d, steps } = await existing(w);
  const offset = () => readFeedOffsetValue(d.s, d.id);
  return {
    steps: [
      ...steps,
      ...newSpace(d),
      chess(d),
      openPuzzles(d),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        await solving(d);
      }),
      ...editPuzzleDifficulty(d, offset),
      via(
        'Saves permitted feed choices online',
        'Puzzle Feed: Feed saved',
        async () => {
          await w.s.apply(savePuzzleFeedSettings, d.id);
          await d.hidden(H.chessPuzzleFeedOffsetIncrease);
        }
      ),
      via(
        'Returns to puzzles after saving the feed',
        'App: Puzzles',
        async () => {
          await d.see(H.chessPuzzlePlayScreen);
        }
      ),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        await solving(d);
      }),
    ],
    ends: {
      'Puzzles: Solving': async () => {
        await w.s.apply(openPuzzleFeedSettings, d.id);
        expect(await offset()).toBe(50);
        await w.s.apply(savePuzzleFeedSettings, d.id);
        await solving(d);
      },
    },
  };
}
export async function practice(w: AppWorld): Promise<Path> {
  const d = await device(w);
  await w.journey.openLink('/chess/puzzle/01Xbe');
  await d.see(H.chessPuzzleBoardFrame);
  expect(await solving(d)).toBe('01Xbe');
  await solve(d)[2]();
  await w.s.apply(stopSpace, d.id);
  await d.hit(H.spaceStoppedBack);
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      via('Opens a shared puzzle link', 'App: Puzzle links', async () => {
        expect(await starts(d)).toHaveLength(1);
        await w.journey.openLink('/chess/puzzle/01Xbe');
        await takeSpaceControlIfNeeded(d.ui);
        await d.see(H.chessPuzzleBoardFrame);
      }),
      via(
        'The linked puzzle opens for practice',
        'Puzzle Links: Practice linked puzzle',
        async () => {
          expect(await isPuzzleAttemptRated(d.s, d.id)).toBe(false);
          expect(await readPuzzleOnBoard(d.s, d.id)).toBe('01Xbe');
        }
      ),
      via('Practices the linked puzzle', 'Puzzles: Solving', async () => {
        await solving(d);
      }),
    ],
    ends: {
      'Puzzles: Solving': async () => {
        expect(await solving(d)).toBe('01Xbe');
        expect(await starts(d)).toHaveLength(1);
      },
    },
  };
}
export async function history(w: AppWorld): Promise<Path> {
  const d = await device(w);
  let id = '';
  const row = () => readGameLogRow(d.s, d.id, id);
  let recorded: Awaited<ReturnType<typeof row>> = null;
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      openPuzzles(d),
      ready(d, (x) => {
        id = x;
      }),
      solve(d),
      via('Opens the puzzle’s history', 'App: Puzzle history', async () => {
        await w.s.apply(showGamePuzzleStats, d.id, 'chess');
        await w.s.apply(openPuzzleStatsPlace, d.id, 'log');
        recorded = await row();
        expect(recorded?.title).toMatch(/solved/i);
        expect(typeof recorded?.change).toBe('number');
      }),
      via(
        'Opens a recorded puzzle attempt',
        'Puzzle History: Reviewing an attempt',
        async () => {
          await w.s.apply(openPuzzleReviewFromLog, d.id, id);
          expect((await readPuzzleReview(d.s, d.id))?.of).toBeGreaterThan(0);
        }
      ),
      via(
        'Moves through the recorded attempt',
        'Puzzle History: Reviewing an attempt',
        async () => {
          await w.s.apply(useReviewControl, d.id, 'start');
          const first = await readPuzzleReviewPosition(d.s, d.id);
          expect(first).toBeTruthy();
          await w.s.apply(useReviewControl, d.id, 'forward');
          expect(await readPuzzleReviewPosition(d.s, d.id)).not.toBe(first);
        }
      ),
      via(
        'Returns to puzzle results',
        'Puzzle History: Puzzle results',
        async () => {
          await d.hit(H.navBack);
          await d.see(H.chessGameLogRow(id));
        }
      ),
    ],
    ends: {
      'Puzzle History: Puzzle results': async () => {
        expect(await row()).toEqual(recorded);
      },
    },
  };
}
