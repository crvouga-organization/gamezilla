import { expect } from 'bun:test';
import {
  changeInvestigatedApp,
  checkpointCanRestore,
  checkpointChoices,
  checkpointOperation,
  investigatePeople,
  restoredApps,
  saveCheckpoint,
} from '@apps/harness-ts/developer-checkpoints';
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
  releaseResult,
  runReleaseCheck,
} from '@apps/harness-ts/developer-release';
import {
  chooseWorldDevice,
  provideWorldDevices,
  shownWorldDevices,
} from '@apps/harness-ts/developer-world-views';
import type {
  AppWorld,
  Path,
  Transition,
} from '@libs/runtime-harness-ts/journey-route';
import { via } from '@libs/runtime-harness-ts/journey-route';

export function openTools(w: AppWorld): Transition {
  return [
    'Opens the testing tool',
    ['App: Tools'],
    async () => {
      await w.s.apply(provideWorldDevices, true);
      await w.s.apply(chooseWorldDevice, 'alice');
      expect(await w.s.read(shownWorldDevices)).toEqual(['alice']);
    },
  ];
}
const saved = 'Before the invitation';
const incompatible = 'Old edition';
async function expectRestored(w: AppWorld) {
  const apps = await w.s.read(restoredApps, saved);
  expect(apps.map((x) => x.id).sort()).toEqual(['alice', 'bob']);
  for (const app of apps) expect(app.shown).toBe(app.saved);
}
export function checkpoints(w: AppWorld): Transition[] {
  return [
    openTools(w),
    via('Opens test worlds', 'Tools: Test worlds', async () => {
      await w.s.apply(investigatePeople);
      await w.s.apply(chooseWorldDevice, 'bob');
      expect(await w.s.read(shownWorldDevices)).toEqual(['bob']);
    }),
    via('Opens test checkpoints', 'Test Worlds: Checkpoints', async () => {
      expect(await w.s.read(checkpointChoices)).toHaveLength(0);
    }),
    via(
      'Saves the current test world as a checkpoint',
      'Test Worlds: Checkpoints',
      async () => {
        await w.s.apply(saveCheckpoint, saved);
        expect(
          (await w.s.read(checkpointChoices)).map((c) => c.label)
        ).toContain(saved);
      }
    ),
  ];
}
export function restore(w: AppWorld): Promise<Path> {
  return Promise.resolve({
    steps: [
      ...checkpoints(w),
      via(
        'Selects an incompatible checkpoint',
        'Test Worlds: Incompatible checkpoint',
        async () => {
          await w.s.apply(changeInvestigatedApp);
          expect(
            (await w.s.read(restoredApps, saved)).some(
              (x) => x.id === 'alice' && x.saved !== x.shown
            )
          ).toBe(true);
          await w.s.apply(saveCheckpoint, incompatible, true);
          await w.s.apply(checkpointOperation, 'select', incompatible);
          expect(await w.s.read(checkpointCanRestore)).toBe(false);
        }
      ),
      via(
        'Returns to test checkpoints',
        'Test Worlds: Checkpoints',
        async () => {
          await w.s.apply(checkpointOperation, 'select', saved);
          expect(await w.s.read(checkpointCanRestore)).toBe(true);
        }
      ),
      via(
        'Restores a compatible checkpoint',
        'Test Worlds: Restored world',
        async () => {
          await w.s.apply(checkpointOperation, 'restore', saved);
          await expectRestored(w);
        }
      ),
      via(
        'Returns to the selected test device',
        'Test Worlds: Selected device',
        async () => {
          await w.s.apply(chooseWorldDevice, 'bob', true);
          expect(await w.s.read(shownWorldDevices)).toEqual(['bob']);
        }
      ),
    ],
    ends: {
      'Test Worlds: Selected device': async () => {
        expect(await w.s.read(shownWorldDevices)).toEqual(['bob']);
        await expectRestored(w);
      },
    },
  });
}
function correctAndRun(w: AppWorld, getCopy: () => string): Transition[] {
  return [
    via(
      'Runs the copied notebook question',
      'Notebook: Answering a question',
      async () => {
        await w.s.apply(editNotebookQuestion, 'run', getCopy());
      }
    ),
    via('The notebook answer fails', 'Notebook: Answer failed', async () => {
      const answer = await w.s.read(notebookAnswer);
      expect(answer?.error).toContain('nonexistent_investigation_table');
      expect(answer?.statements).toHaveLength(0);
    }),
    via(
      'Runs the failed notebook question again',
      'Notebook: Answering a question',
      async () => {
        await w.s.apply(editNotebookQuestion, 'edit-spaces', getCopy());
        expect(await w.s.read(notebookAnswer)).toBeNull();
        await w.s.apply(editNotebookQuestion, 'run', getCopy());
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
  ];
}

export function notebook(w: AppWorld): Promise<Path> {
  return new Promise<Path>((resolve) => {
    let copy = '',
      original = '';
    const cells = async () => (await w.s.read(shownNotebook))?.cells;
    resolve({
      steps: [
        openTools(w),
        via('Opens data notebooks', 'Tools: Data notebook', async () => {
          await w.s.apply(saveNotebookQuestion, 'alice', 'invalid');
          await w.s.apply(openNotebook, 'alice');
          original = (await cells())?.[0]?.sql ?? '';
          expect(original).toBeTruthy();
        }),
        via(
          'Duplicates a notebook question',
          'Notebook: Copied question',
          async () => {
            await w.s.apply(editNotebookQuestion, 'duplicate');
            const both = await cells();
            expect(both).toHaveLength(2);
            copy = both?.[1]?.id ?? '';
            expect(copy).toBeTruthy();
            expect(copy).not.toBe(both?.[0]?.id);
            expect(both?.[1]?.sql).toBe(original);
            expect(await w.s.read(notebookAnswer)).toBeNull();
          }
        ),
        ...correctAndRun(w, () => copy),
        via('Returns to the notebook', 'Notebook: Notebook', async () => {
          await w.s.apply(openNotebook, 'alice');
          expect(await w.s.read(notebookAnswer)).toBeNull();
        }),
      ],
      ends: {
        'Notebook: Notebook': async () => {
          expect(await cells()).toMatchObject([
            { id: 'original', sql: original },
            { id: copy, sql: SPACES_QUESTION },
          ]);
        },
      },
    });
  });
}
export async function permitted(w: AppWorld) {
  expect(await w.s.read(releaseResult)).toEqual({
    edition: 'current',
    status: 'pass',
    problems: [],
  });
}
export function release(w: AppWorld): Promise<Path> {
  return new Promise<Path>((resolve) => {
    resolve({
      steps: [
        openTools(w),
        via('Opens release evidence', 'Tools: Release check', async () => {
          await w.s.apply(provideReleaseEvidence, 'earlier');
          expect(await w.s.read(currentReleaseEvidence)).toHaveLength(0);
        }),
        via('Runs the release check', 'Release: Checking release', async () => {
          await w.s.apply(runReleaseCheck);
        }),
        via(
          'Any evidence is missing, unknown, skipped, stale, manual or for another edition',
          'Release: Release refused',
          async () => {
            const result = await w.s.read(releaseResult);
            expect(result?.status).toBe('fail');
            expect(result?.problems).toContain('earlier-edition');
          }
        ),
        via(
          'Supplies new automated evidence and checks again',
          'Release: Release evidence',
          async () => {
            await w.s.apply(provideReleaseEvidence, 'passing');
            expect(await w.s.read(currentReleaseEvidence)).toMatchObject([
              { edition: 'current', automated: true, status: 'pass' },
            ]);
          }
        ),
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
      ],
      ends: { 'Release: Release permitted': () => permitted(w) },
    });
  });
}
