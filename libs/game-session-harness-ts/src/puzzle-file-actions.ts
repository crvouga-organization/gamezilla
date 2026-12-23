import { catalogueSource } from '@libs/game-puzzle-catalogue-shared-ts/catalogue-source-contracts';
import { actorUi, pollUntil, scenarioAction } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { actorLocalSql } from '@libs/harness-ts/identity';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { twoPartPuzzleFile } from './puzzle-file-fixtures';
import { puzzleFileGameOf } from './puzzle-file-game';
import { openPuzzleLoader, showLoaderPlace } from './puzzle-loader-places';
import { surveyPuzzleSource } from './puzzle-source-ui';

const SOURCE_CHECK_PATH = '/api/query';
const SOURCE_SAVE_METHOD = 'PUT';
const SOURCE_SAVE_PATH = '/api/blobs/*';

export const leavePuzzleLoading = scenarioAction({
  name: 'leavePuzzleLoading',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    await actorUi(s, who);
    await s.actors.get(who)?.openLink('/');
    await s.session.waitForIdle();
  },
});

export const controlPuzzleFileCheck = scenarioAction({
  name: 'controlPuzzleFileCheck',
  act: (s, outcome: 'hold' | 'fail' | null, actor?: string) => {
    s.harness.loadBalancer.requests.set(
      actor ?? 'alice',
      'POST',
      SOURCE_CHECK_PATH,
      outcome
    );
    return Promise.resolve();
  },
});

export const forgetPuzzleFileChecks = scenarioAction({
  name: 'forgetPuzzleFileChecks',
  act: async (s, actor?: string) => {
    const db = actorLocalSql(s, actor ?? 'alice');
    if (db === null) return;
    await db.run(
      sql`DELETE FROM sync_engine_query_snapshots WHERE sync_engine_query_snapshots.query_name = ${catalogueSource.name}`
    );
  },
});

export const reopenPuzzleFile = scenarioAction({
  name: 'reopenPuzzleFile',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    await Promise.resolve(leavePuzzleLoading.act(s, who));
    await openPuzzleLoader(s, who);
    await s.session.waitForIdle();
  },
});

export const reopenPuzzleFileWithCheck = scenarioAction({
  name: 'reopenPuzzleFileWithCheck',
  act: async (s, outcome: 'hold' | 'fail' | null, actor?: string) => {
    const who = actor ?? 'alice';
    await Promise.resolve(leavePuzzleLoading.act(s, who));
    s.harness.loadBalancer.requests.set(
      who,
      'POST',
      SOURCE_CHECK_PATH,
      outcome
    );
    await openPuzzleLoader(s, who);
    await s.session.waitForIdle();
  },
});

export const checkPuzzleFileAgain = scenarioAction({
  name: 'checkPuzzleFileAgain',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    const ui = await actorUi(s, who);
    await showLoaderPlace(s, who, 'source');
    const recheck = ui.get('puzzle-source-recheck');
    if (await recheck.isVisible()) {
      if ((await recheck.attribute('disabled')) === null) await recheck.tap();
    } else await Promise.resolve(reopenPuzzleFile.act(s, who));
    await s.session.waitForIdle();
  },
});

export const choosePuzzleFile = scenarioAction({
  name: 'choosePuzzleFile',
  act: async (s, invalid?: boolean, actor?: string) => {
    const who = actor ?? 'alice';
    const isInvalid = invalid ?? false;
    const ui = await actorUi(s, who);
    const { file } = puzzleFileGameOf(s);
    await showLoaderPlace(s, who, 'source');
    await ui.get('puzzle-load-file').selectFile({
      name: `${who}-puzzles.csv`,
      bytes: [
        ...new TextEncoder().encode(
          isInvalid ? file.notAPuzzleFile : twoPartPuzzleFile(file, 2)
        ),
      ],
    });
  },
});

export const saveChosenPuzzleFile = scenarioAction({
  name: 'saveChosenPuzzleFile',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    const ui = await actorUi(s, who);
    await showLoaderPlace(s, who, 'source');
    if (await ui.get('puzzle-source-save').isVisible())
      await ui.get('puzzle-source-save').tap();
    await s.session.waitForIdle();
  },
});

export const controlPuzzleFileSave = scenarioAction({
  name: 'controlPuzzleFileSave',
  act: (s, outcome: 'hold' | 'fail' | null, actor?: string) => {
    s.harness.loadBalancer.requests.set(
      actor ?? 'alice',
      SOURCE_SAVE_METHOD,
      SOURCE_SAVE_PATH,
      outcome
    );
    return Promise.resolve();
  },
});

export const awaitPuzzleFileSaveSettled = scenarioAction({
  name: 'awaitPuzzleFileSaveSettled',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    await pollUntil(
      s,
      async () => ((await surveyPuzzleSource(s, who)).saving ? null : true),
      { maxMs: 15000, description: 'puzzle file save settled' }
    );
  },
});

export const finishSavingChosenPuzzleFile = scenarioAction({
  name: 'finishSavingChosenPuzzleFile',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    const ui = await actorUi(s, who);
    await showLoaderPlace(s, who, 'source');
    if (!(await ui.get('puzzle-source-save').isVisible())) return;
    if ((await surveyPuzzleSource(s, who)).offline) return;
    await Promise.resolve(saveChosenPuzzleFile.act(s, who));
    await pollUntil(
      s,
      async () => {
        const source = await surveyPuzzleSource(s, who);
        return source.saved || source.saveFailed ? true : null;
      },
      { maxMs: 15000, description: 'chosen puzzle file save outcome' }
    );
  },
});

export async function readStopPuzzleChoice(s: ProductHarness, actor = 'alice') {
  const ui = await actorUi(s, actor);
  const visible = await ui.get('puzzle-load-stop-modal').isVisible();
  const text = visible
    ? ((await ui.get('puzzle-load-stop-modal').text()) ?? '')
    : '';
  const failed = visible && /Couldn['’]t stop (loading|uploading)/.test(text);
  const submit = ui.get('puzzle-load-stop-confirm');
  return {
    visible,
    confirming: (await submit.isVisible()) && !failed,
    confirmEnabled:
      (await submit.isVisible()) &&
      (await submit.attribute('disabled')) === null,
    stopping: visible && text.includes('Working'),
    failed,
    succeeded: await ui.get('puzzle-load-stop-success').isVisible(),
    text,
  };
}

export const askToStopPuzzleLoading = scenarioAction({
  name: 'askToStopPuzzleLoading',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    const ui = await actorUi(s, who);
    if (!(await ui.get('puzzle-load-stop').isVisible()))
      await showLoaderPlace(s, who, 'load');
    if (await ui.get('puzzle-load-stop').isVisible())
      await ui.get('puzzle-load-stop').tap();
  },
});

export const cancelStoppingPuzzleLoading = scenarioAction({
  name: 'cancelStoppingPuzzleLoading',
  act: async (s, actor?: string) => {
    const ui = await actorUi(s, actor ?? 'alice');
    await ui.key('escape');
  },
});

export const confirmStoppingPuzzleLoading = scenarioAction({
  name: 'confirmStoppingPuzzleLoading',
  act: async (s, actor?: string) => {
    const ui = await actorUi(s, actor ?? 'alice');
    const confirm = ui.get('puzzle-load-stop-confirm');
    if (
      (await confirm.isVisible()) &&
      (await confirm.attribute('disabled')) === null
    )
      await confirm.tap();
    await s.session.waitForIdle();
  },
});

export const awaitStoppingPuzzleLoading = scenarioAction({
  name: 'awaitStoppingPuzzleLoading',
  act: async (s, actor?: string) => {
    const who = actor ?? 'alice';
    await pollUntil(
      s,
      async () => ((await readStopPuzzleChoice(s, who)).stopping ? true : null),
      { maxMs: 15000, description: 'unfinished stop shown as stopping' }
    );
  },
});

export const controlStoppingPuzzleLoading = scenarioAction({
  name: 'controlStoppingPuzzleLoading',
  act: (s, outcome: 'hold' | 'fail' | null, actor?: string) => {
    s.harness.loadBalancer.requests.set(
      actor ?? 'alice',
      'POST',
      '/api/mutations',
      outcome
    );
    return Promise.resolve();
  },
});
