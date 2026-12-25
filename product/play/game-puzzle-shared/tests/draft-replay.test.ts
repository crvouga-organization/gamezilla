import { expect, test } from 'bun:test';
import {
  readContentDocument,
  readContentDraft,
} from '@libs/game-puzzle-shared-ts/content-store';
import { savePuzzleContentDraftMutation as save } from '@libs/game-puzzle-shared-ts/save-content-draft-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  CONTENT_BODY,
  createContentFixture,
  withContentFixture,
} from './content-fixture';

// regression: puzzle-pending-draft-rebase-loses-head
test('a pending draft restores its head after an earlier snapshot while an older replay cannot undo later editing', async () => {
  await withContentFixture(async (f) => {
    await createContentFixture(f, { id: 'river', title: 'River' });
    const args = {
      documentId: 'river',
      draftId: 'valley',
      parentId: 'river-first',
      body: { ...CONTENT_BODY, title: 'Valley' },
    };
    const replay = () =>
      f.db.transaction((tx) => save.run({ tx, env: f.env }, args));
    await replay();
    const saved = await readContentDraft(f.db, 'valley');
    await f.db.run(
      sql`UPDATE puzzle_content_documents SET working_draft_id = ${'river-first'} WHERE id = ${'river'}`
    );
    await replay();
    expect((await readContentDocument(f.db, 'river'))?.working_draft_id).toBe(
      'valley'
    );
    expect(await readContentDraft(f.db, 'valley')).toEqual(saved);
    await f.db.transaction((tx) =>
      save.run(
        { tx, env: f.env },
        {
          ...args,
          draftId: 'evening',
          parentId: 'valley',
          body: { ...CONTENT_BODY, title: 'Evening' },
        }
      )
    );
    await replay();
    expect((await readContentDocument(f.db, 'river'))?.working_draft_id).toBe(
      'evening'
    );
  });
});

test('savePuzzleContentDraft writes draft and document without a conflicting follow-up draft update and marks stale parents conflicted', async () => {
  await withContentFixture(async (f) => {
    await createContentFixture(f, { id: 'harbor', title: 'Harbor' });
    const writeSql: string[] = [];
    const runWithRecording = async (
      args: Parameters<typeof save.run>[1]
    ): Promise<void> => {
      writeSql.length = 0;
      await f.db.transaction((tx) => {
        const recording = {
          ...tx,
          run: (query: Parameters<typeof tx.run>[0]) => {
            writeSql.push(query.sql.replace(/\s+/g, ' ').trim());
            return tx.run(query);
          },
        };
        return save.run({ tx: recording, env: f.env }, args);
      });
    };

    await runWithRecording({
      documentId: 'harbor',
      draftId: 'pier',
      parentId: 'harbor-first',
      body: { ...CONTENT_BODY, title: 'Pier' },
    });
    expect(
      writeSql.filter((statement) =>
        statement.startsWith('UPDATE puzzle_content_drafts')
      )
    ).toEqual([]);
    expect((await readContentDraft(f.db, 'pier'))?.conflicted).toBe(false);
    expect((await readContentDocument(f.db, 'harbor'))?.working_draft_id).toBe(
      'pier'
    );

    await runWithRecording({
      documentId: 'harbor',
      draftId: 'stale-branch',
      parentId: 'harbor-first',
      body: { ...CONTENT_BODY, title: 'Stale' },
    });
    expect(writeSql).toHaveLength(1);
    expect(writeSql[0]).toMatch(/^INSERT INTO puzzle_content_drafts\b/);
    expect((await readContentDraft(f.db, 'stale-branch'))?.conflicted).toBe(
      true
    );
    expect((await readContentDocument(f.db, 'harbor'))?.working_draft_id).toBe(
      'pier'
    );
  });
});
