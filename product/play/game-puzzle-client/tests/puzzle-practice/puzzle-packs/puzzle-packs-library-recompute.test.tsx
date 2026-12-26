import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  libraryPacksWithRoom,
  useLibraryLists,
} from '@product/game-puzzle-client/puzzle-packs-library-screen';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import type { ContentText } from '@product/moderation-client/use-content-text';
import { markWritten } from '@product/moderation-shared/user-written';
import { Publication } from '@product/ui-records-client/library';

import { cleanup, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';

afterEach(cleanup);

const editionIds = (index: number) => ({
  documentId: `document-${index}`,
  revisionId: `revision-${index}`,
});

function library(count: number): PuzzlePacksLibrary {
  const rows = Array.from({ length: count }, (_, index) => editionIds(index));
  return {
    documents: rows.map((row) => ({
      id: row.documentId,
      game_id: 'counting',
      owner_id: 'someone',
      kind: 'puzzle',
      working_draft_id: null,
      published_revision_id: row.revisionId,
      publication_count: 1,
      status: 'published',
      published_at: null,
      deleted_at: null,
    })),
    revisions: rows.map((row, index) => ({
      id: row.revisionId,
      document_id: row.documentId,
      game_id: 'counting',
      owner_id: 'someone',
      kind: 'puzzle',
      edition: 1,
      rules_version: 1,
      title: markWritten('puzzleTitle', `Puzzle ${index}`),
      description: markWritten('puzzleDescription', ''),
      definition: `board-${index}`,
      difficulty: 'Easy',
      deleted_at: null,
    })),
    drafts: [],
  };
}

test('reading the lists card by card builds each entry once per library change', () => {
  let titled = 0;
  const text: ContentText = {
    title: (content) => {
      titled++;
      return content?.id ?? '';
    },
    description: () => '',
  };
  createRoot((dispose) => {
    const [content, setContent] = createSignal(library(40), {
      ownedWrite: true,
    });
    const lists = useLibraryLists(
      {
        content,
        play: () => ({ attempts: [], completions: [], positions: [] }),
        pages: {
          published: { documents: () => content().documents },
          owned: { limit: () => 32 },
          attempts: { limit: () => 32 },
        },
      },
      {
        gameId: 'counting',
        game: {
          rulesVersion: 1,
          get rules(): never {
            throw new Error('No attempts');
          },
        },
        myId: () => 'me',
        text,
      }
    );
    const readEveryCard = (): void => {
      for (let card = 0; card < 40; card++) {
        expect(lists.published()[card]?.preview).toBe(`board-${card}`);
      }
    };
    flush();
    readEveryCard();
    expect(titled).toBe(40);
    setContent(library(41));
    flush();
    readEveryCard();
    expect(titled).toBe(81);
    dispose();
  });
});

test('a rebuilt list leaves an unchanged board drawn', () => {
  let drawn = 0;
  const [entry, setEntry] = createSignal({ preview: 'board-7' });
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <Publication
        purpose="edition"
        kind="puzzle"
        preview={entry().preview}
        renderPreview={(definition) => {
          drawn++;
          return <Observation testId="board">{definition}</Observation>;
        }}
      />
    </TaskContext>
  ));
  flush();
  const before = drawn;
  const board = screen.getByTestId('board');
  setEntry({ preview: 'board-7' });
  flush();
  expect(drawn).toBe(before);
  expect(screen.getByTestId('board')).toBe(board);
  setEntry({ preview: 'board-8' });
  flush();
  expect(screen.getByTestId('board').textContent).toBe('board-8');
});

test('a shared room pack always follows starter packs so reconnect never shifts starter cards down', () => {
  const starters = [
    {
      id: 'bundled-1',
      document_id: 'bundled:sokoban:sokoban-starter',
      kind: 'pack' as const,
      difficulty: '',
      title: 'Warehouse Basics',
      description: 'First pack',
    },
    {
      id: 'bundled-2',
      document_id: 'bundled:sokoban:boxoban-1',
      kind: 'pack' as const,
      difficulty: '',
      title: 'Boxoban 1',
      description: 'Second pack',
    },
  ];
  const room = {
    title: 'Room puzzles',
    description: 'Shared',
    items: [{ id: 1, title: 'One', hint: '' }],
    selected: 1,
    solved: [],
    complete: false,
    status: '',
    disabled: false,
    occupied: false,
    seat: -1,
    vacant: 1,
    canUndo: false,
    canRestart: false,
    Board: () => null,
    select: () => undefined,
    take: () => undefined,
    leave: () => undefined,
    undo: () => undefined,
    restart: () => undefined,
  };
  const onlineBefore = libraryPacksWithRoom(starters, room);
  const offline = libraryPacksWithRoom(starters, undefined);
  const onlineAfter = libraryPacksWithRoom(starters, room);

  expect(onlineBefore.map((entry) => entry.id)).toEqual([
    'bundled-1',
    'bundled-2',
    'room-puzzles',
  ]);
  expect(offline.map((entry) => entry.id)).toEqual(['bundled-1', 'bundled-2']);
  expect(onlineAfter.map((entry) => entry.id)).toEqual([
    'bundled-1',
    'bundled-2',
    'room-puzzles',
  ]);
});
