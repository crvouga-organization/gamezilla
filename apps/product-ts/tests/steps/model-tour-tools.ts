import { expect } from 'bun:test';
import {
  editNotebookQuestion,
  notebookAnswer,
  openNotebook,
  SPACES_QUESTION,
  saveNotebookQuestion,
  shownNotebook,
} from '@apps/harness-ts/developer-notebook';
import {
  currentReleaseEvidence,
  provideReleaseEvidence,
  runReleaseCheck,
} from '@apps/harness-ts/developer-release';
import type {
  AppWorld,
  Transition,
} from '@libs/runtime-harness-ts/journey-route';
import { via } from '@libs/runtime-harness-ts/journey-route';
import { transition } from '@libs/runtime-harness-ts/journey-tour-play';
import {
  followTrail,
  recordTrail,
  trailRead,
} from '@libs/runtime-harness-ts/privacy-retention';
import {
  boardSystem,
  finishAnimation,
  readBoard,
  selectSquare,
  setupBoard,
} from '@pkgs/chess-board-root-harness-ts/chess-board';
import {
  readInteraction,
  readPiece,
} from '@pkgs/chess-board-root-harness-ts/interaction-reads';
import { SAFETY_INDEX } from '@pkgs/db-indexes-root-harness-ts/index-safety-fixtures';
import {
  INDEX_SAFETY_TARGET,
  runSafetyPlan,
  runSafetyReconcile,
  selectSafetyFixture,
} from '@pkgs/db-indexes-root-harness-ts/index-safety-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import { tick } from '@pkgs/matchmaking-root-harness-ts/actions';
import { waitForMatch } from '@pkgs/matchmaking-root-harness-ts/lobby';
import {
  participantIds,
  statusOf,
} from '@pkgs/matchmaking-root-harness-ts/observations';
import { expectStatus } from '@pkgs/matchmaking-root-harness-ts/result-guards';
import { matchmaking } from '@pkgs/matchmaking-root-harness-ts/system';
import { independent, notes, room } from './model-examples';
import { checkpoints, openTools, permitted } from './model-tools';

function home(w: AppWorld): Transition {
  return [
    'Returns to the testing tool',
    ['Tools: Tool home'],
    async () => {
      await openTools(w)[2]();
    },
  ];
}
function inspectRelease(w: AppWorld): Transition[] {
  return [
    home(w),
    via('Opens release evidence', 'Tools: Release check', async () => {
      await w.s.apply(provideReleaseEvidence, 'passing');
      expect((await w.s.read(currentReleaseEvidence)).length).toBeGreaterThan(
        0
      );
    }),
    via('Runs the release check', 'Release: Checking release', async () => {
      await w.s.apply(runReleaseCheck);
    }),
    via(
      'Every required obligation has a current automated pass',
      'Release: Release permitted',
      async () => {
        await permitted(w);
      }
    ),
  ];
}

async function verifyEnvironment(w: AppWorld) {
  const s = await w.s.read((surface) => surface);
  expect(s.harness.serverIds().length).toBeGreaterThan(0);
  expect(s.harness.composition.name).toBe('developer-tools');
}
function investigation(w: AppWorld): Transition[] {
  return [
    ...checkpoints(w),
    home(w),
    via('Opens data notebooks', 'Tools: Data notebook', async () => {
      await w.s.apply(saveNotebookQuestion, 'alice', 'spaces');
      await w.s.apply(openNotebook, 'alice');
      expect((await w.s.read(shownNotebook))?.cells[0]?.sql).toBe(
        SPACES_QUESTION
      );
    }),
    via(
      'Runs a notebook question',
      'Notebook: Answering a question',
      async () => {
        await w.s.apply(editNotebookQuestion, 'run');
      }
    ),
    via(
      'The notebook answer succeeds',
      'Notebook: Answer available',
      async () => {
        const answer = await w.s.read(notebookAnswer);
        expect(answer?.error).toBeNull();
        expect(answer?.statements).toMatchObject([
          { kind: 'rows', sql: SPACES_QUESTION },
        ]);
      }
    ),
    ...inspectRelease(w),
    home(w),
    via('Opens environment information', 'Tools: Environment', async () => {
      await verifyEnvironment(w);
    }),
    via(
      'Investigates app trouble',
      'Environment: Investigation trail',
      async () => {
        await w.s.apply(recordTrail, 'alice', 0);
        await w.s.apply(followTrail, 'alice');
        expect(await w.s.read(trailRead)).toEqual({
          event: 'opened the app',
          person: 'alice',
        });
      }
    ),
    via(
      'Returns to environment information',
      'Environment: Declared environment',
      async () => {
        await verifyEnvironment(w);
      }
    ),
    home(w),
  ];
}
async function pairing(w: AppWorld): Promise<Transition[]> {
  const r = await independent(
    w,
    matchmaking.run({ seed: w.ctx.testId, args: { replicas: 3 } })
  );
  const wait = (person: string) =>
    r.apply(waitForMatch, { person, rating: 1500, range: 50 });
  const status = async (person: string) =>
    expectStatus(await r.read(statusOf, person));
  return [
    via(
      'Opens the matchmaking example',
      'Tools: Matchmaking example',
      async () => {
        expect(await r.read(participantIds)).toEqual({});
      }
    ),
    via(
      'Starts an allowed matchmaking wait',
      'Matchmaking: Waiting',
      async () => {
        await wait('alice');
        expect((await status('alice'))?.status).toBe('waiting');
      }
    ),
    via('MatchFormed', 'Matchmaking: Complete match', async () => {
      await wait('bob');
      await r.apply(tick, {});
      const first = await status('alice');
      if (first?.status !== 'matched')
        throw new Error('The two players never matched');
      const second = (await r.read(participantIds))['bob'];
      if (!second) throw new Error('Missing second participant');
      expect(first.peers.map((p) => p.participantId)).toEqual([second]);
      expect(await status('bob')).toMatchObject({
        status: 'matched',
        matchId: first.matchId,
      });
    }),
  ];
}
async function move(w: AppWorld): Promise<Transition[]> {
  const r = await independent(w, boardSystem.run({ seed: 424242 }));
  return [
    openTools(w),
    via(
      'Opens the chessboard example',
      'Tools: Chessboard example',
      async () => {
        await r.apply(setupBoard, {});
        expect(await r.read(readPiece, 'g1')).toMatchObject({
          piece: 'knight',
        });
      }
    ),
    via(
      'Selects a movable chess piece',
      'Chess Board: Selected piece',
      async () => {
        await r.apply(selectSquare, 'g1');
        expect((await r.read(readInteraction)).selected).toBe('g1');
      }
    ),
    via('Plays a legal destination', 'Chess Board: Moving pieces', async () => {
      await r.apply(selectSquare, 'f3');
      expect((await r.read(readBoard)).active).toBeGreaterThan(0);
    }),
    via(
      'The board settles after the move',
      'Chess Board: Settled board',
      async () => {
        await r.apply(finishAnimation);
        expect((await r.read(readBoard)).active).toBe(0);
        expect(await r.read(readPiece, 'f3')).toEqual({
          piece: 'knight',
          side: 'White',
        });
        expect(await r.read(readPiece, 'g1')).toBeNull();
      }
    ),
    home(w),
  ];
}
async function indexes(w: AppWorld): Promise<Transition[]> {
  const r = await independent(
    w,
    INDEX_SAFETY_TARGET.open(exampleSetup(w.ctx.testId))
  );
  return [
    via(
      'Opens database maintenance evidence',
      'Tools: Database maintenance',
      async () => {
        await r.apply(selectSafetyFixture, 'above row threshold');
        expect(
          await r.read((s) => s.db.introspectIndexes())
        ).not.toContainEqual(expect.objectContaining({ name: SAFETY_INDEX }));
      }
    ),
    via(
      'Eligible index work is planned',
      'Database Maintenance: Planned maintenance',
      async () => {
        await r.apply(runSafetyPlan);
        expect(await r.read((s) => s.plan?.actions)).toContainEqual(
          expect.objectContaining({ name: SAFETY_INDEX })
        );
      }
    ),
    via(
      'Index work begins',
      'Database Maintenance: Running maintenance',
      async () => {
        await r.apply(runSafetyReconcile);
        expect(await r.read((s) => s.writes.length)).toBeGreaterThan(0);
      }
    ),
    via(
      'Index work completes',
      'Database Maintenance: Completed maintenance',
      async () => {
        expect(await r.read((s) => s.report?.remaining)).toEqual([]);
        expect(await r.read((s) => s.report?.failed)).toEqual([]);
        expect(await r.read((s) => s.db.introspectIndexes())).toContainEqual(
          expect.objectContaining({
            name: SAFETY_INDEX,
            isOwned: true,
            isValid: true,
          })
        );
      }
    ),
    home(w),
  ];
}
export async function tools(w: AppWorld): Promise<Transition[]> {
  const note = (await notes(w)).steps;
  const shared = (await room(w)).steps;
  return [
    ...investigation(w),
    transition(note, 'Opens the notes example'),
    transition(note, 'Writes an allowed note offline'),
    transition(note, 'Connection returns and accepts the note'),
    home(w),
    transition(shared, 'Opens the room example'),
    transition(shared, 'Claims the unowned example room'),
    home(w),
    ...(await pairing(w)),
    ...(await move(w)),
    ...(await indexes(w)),
  ];
}
