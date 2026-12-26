import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { pickGame } from '@product/game-session-harness/game-navigation';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { dumpProductHarnessClientDurable } from '@product/test-world-harness/client-durable';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorLocalSql } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { openConformanceHarness } from './conformance-world';

function reviewLog(s: ProductHarness, actor: string) {
  const saved = dumpProductHarnessClientDurable(
    s.harness.clientNamespace(actor)
  );
  return saved['lessons.review/results-v1'];
}

async function completions(s: ProductHarness, actor: string) {
  const db = actorLocalSql(s, actor);
  if (!db) throw new Error('Missing lesson store');
  const rows = await db.query(
    sql<{
      lesson_id: string;
    }>`SELECT lesson_id FROM game_lesson_completions WHERE game_id = 'connect-four' AND deleted_at IS NULL`
  );
  return rows.map((row) => row.lesson_id);
}

test('a classroom watcher follows an assisted skill check without inheriting the host’s progress or review queue', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = await s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('No classroom link');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  await s.apply(pickGame, 'alice', 'connect-four');
  const host = await s.read(actorUi, 'alice');
  const watcher = await s.read(actorUi, 'bob');
  await host.get('game-choice-how-to-play').tap();
  await host.get('practice-find').tap();
  await host.get('practice-search').input('edge');
  await host.get('practice-lesson-1').expect.hidden();
  await s.read(bringToFront, 'bob');
  await watcher.get('practice-lesson-1').expect.visible();
  await watcher.get('practice-search').expect.hidden();
  await s.read(bringToFront, 'alice');
  await host.get('practice-lesson-9').tap();
  await s.read(bringToFront, 'bob');
  await watcher.get('practice-prompt').expect.visible();
  await watcher.get('practice-hint').expect.hidden();
  await watcher.get('practice-retry').expect.hidden();
  await s.read(bringToFront, 'alice');
  await host.get('practice-hint').tap();
  for (const column of [4, 7, 7])
    await host.get('practice-board-column-' + column).tap();
  await host.get('practice-next').expect.visible();
  await s.read(bringToFront, 'bob');
  await watcher.get('practice-waiting').expect.visible();
  await watcher.get('practice-next').expect.hidden();
  await s.read(bringToFront, 'alice');
  await host.get('practice-syllabus').tap();
  await host.get('practice-review').expect.visible();
  await host
    .get('practice-lesson-9')
    .expect.text('Review again', { exact: false });
  await s.read(bringToFront, 'bob');
  await watcher.get('practice-lesson-9').expect.visible();
  await watcher.get('practice-review').expect.hidden();
  expect(await watcher.get('practice-lesson-9').text()).not.toContain(
    'Review again'
  );
  expect(await s.read(completions, 'alice')).toEqual(['edge-finish']);
  expect(await s.read(completions, 'bob')).toEqual([]);
  const saved = await s.read(reviewLog, 'alice');
  expect(saved).toContain('edge-finish');
  expect(saved).toContain('assisted');
  expect(await s.read(reviewLog, 'bob')).toBeUndefined();
}, 120000);
