import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { packPractice } from '@product/game-puzzle-client/puzzle-pack-practice';
import {
  ContentPlayPacksView,
  packToContinue,
} from '@product/game-puzzle-client/puzzle-packs-library-hub-view';
import { useLibraryLists } from '@product/game-puzzle-client/puzzle-packs-library-screen';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { indexPacks } from '@product/game-puzzle-shared/puzzle-pack-progress';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { VIEW } from './puzzle-packs-library-fixtures';

afterEach(cleanup);
const game: PuzzlePacks = {
  rulesVersion: 1,
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};
const gameId = 'counting';
const content = {
  drafts: [],
  ...builtInEditions(
    gameId,
    game,
    ['A', 'B'].map((pack) => ({
      id: pack,
      title: 'Pack ' + pack,
      description: '',
      puzzles: [1, 2, 3].map((n) => ({
        id: pack + n,
        title: pack + n,
        description: '',
        difficulty: 'Easy',
        definition: 'Board ' + pack + n,
        witness: [],
      })),
    }))
  ),
};

function row(title: string) {
  const found = content.revisions.find(
    (entry) => storedText(entry.title) === title
  );
  if (!found) throw new Error('Missing fixture ' + title);
  return found;
}
const a = row('Pack A');
const b = row('Pack B');

function attempt(
  pack: ContentRevision,
  title: string,
  order: number
): ContentAttempt {
  const source = row(title);
  return {
    id: 'attempt-' + order,
    owner_id: 'me',
    game_id: gameId,
    source_id: source.id,
    puzzle_id: source.document_id,
    pack_revision_id: pack.id,
    current_position_id: 'position-' + order,
    mode: 'ordinary',
    activity_order: order,
    updated_at: '',
    deleted_at: null,
    rules_version: game.rulesVersion,
  };
}

function completion(source: ContentRevision) {
  return {
    id: 'credit-' + source.id,
    owner_id: 'me',
    attempt_id: 'original',
    position_id: 'solved',
    puzzle_id: source.document_id,
    puzzle_revision_id: source.id,
    statistics: '{}',
    deleted_at: null,
  };
}

function packs(play: AttemptLibrary, library: PuzzlePacksLibrary = content) {
  return createRoot((dispose) => {
    const lists = useLibraryLists(
      {
        content: () => library,
        play: () => play,
        pages: {
          published: { documents: () => [] },
          owned: { limit: () => 1 },
          attempts: { limit: () => 1 },
        },
      },
      {
        game,
        gameId,
        myId: () => 'me',
        text: {
          title: (entry) => storedText(entry?.title) ?? '',
          description: () => '',
        },
      }
    );
    const bundled = lists.bundled();
    dispose();
    return bundled;
  });
}

test('a bundled pack shows a difficulty only when all its puzzles share that grade', () => {
  const play = { attempts: [], completions: [], positions: [] };
  const grades = (revisions: readonly ContentRevision[]) =>
    packs(play, { ...content, revisions }).map((pack) => pack.difficulty);
  const last = row('A3');
  expect(grades(content.revisions)).toEqual(['Easy', 'Easy']);
  expect(grades(content.revisions.filter((item) => item !== last))).toEqual([
    '',
    'Easy',
  ]);
  expect(
    grades(
      content.revisions.map((item) =>
        item === last ? { ...item, difficulty: 'Hard' } : item
      )
    )
  ).toEqual(['', 'Easy']);
});

test('Continue names the last unfinished board even with no solves or just one pack', () => {
  const items = packs({
    attempts: [attempt(a, 'A1', 2), attempt(b, 'B3', 3)],
    completions: [completion(row('A2'))],
    positions: [],
  });
  const recent = packToContinue(items);
  expect(recent?.id).toBe(b.id);
  expect(recent?.resume).toEqual({
    revisionId: row('B3').id,
    title: 'B3',
    preview: 'Board B3',
  });
  expect(recent?.progress?.segments).toEqual(['open', 'open', 'current']);
  const opened: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentPlayPacksView
        view={{
          ...VIEW,
          bundledPacks: items.filter((pack) => pack.id === b.id),
          onContinuePack: (id) => opened.push(id),
        }}
      />
    </TaskContext>
  ));
  flush();
  const card = screen.getByTestId('content-pack-continue-card');
  expect(card.textContent).toContain('In progress · B3');
  expect(card.textContent).toContain('0 of 3 solved');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(opened).toEqual([b.id]);
});

test('credited replays, older duplicates, finished boards, wrong games and playtests cannot displace saved progress', () => {
  const finished = attempt(b, 'B2', 3);
  const items = packs({
    attempts: [
      { ...attempt(b, 'B1', 9), owner_id: 'other' },
      { ...attempt(b, 'B1', 8), game_id: 'other' },
      { ...attempt(b, 'B1', 7), mode: 'playtest' },
      { ...attempt(b, 'B1', 6), rules_version: 0 },
      attempt(a, 'A2', 5),
      attempt(b, 'B3', 4),
      finished,
      attempt(b, 'B2', 2),
      attempt(a, 'A3', 1),
    ],
    positions: [
      {
        id: finished.current_position_id,
        attempt_id: finished.id,
        owner_id: 'me',
        parent_id: null,
        conflicted: false,
        deleted_at: null,
        history: JSON.stringify({
          entries: [{ action: null, state: 'done' }],
          cursor: 0,
        }),
      },
    ],
    completions: [completion(row('A2')), completion(row('B3'))],
  });
  const current = packToContinue(items);
  expect(current?.id).toBe(a.id);
  expect(current?.resume?.revisionId).toBe(row('A3').id);
  expect(current?.progress?.completed).toBe(1);
  expect(current?.progress?.segments).toEqual(['open', 'done', 'current']);
});

function scored(title: string, stars: number) {
  return { ...completion(row(title)), statistics: JSON.stringify({ stars }) };
}

function reviewed(title: string, daysAgo: number, state = 'done') {
  const pack = title.startsWith('A') ? a : b;
  const current = {
    ...attempt(pack, title, 100 - daysAgo),
    id: 'attempt-' + title,
    current_position_id: 'position-' + title,
    updated_at: new Date((100 - daysAgo) * 86_400_000).toISOString(),
  };
  const position = {
    id: current.current_position_id,
    attempt_id: current.id,
    owner_id: 'me',
    parent_id: null,
    conflicted: false,
    deleted_at: null,
    history: JSON.stringify({ entries: [{ action: null, state }], cursor: 0 }),
  };
  return { current, position };
}

function review(
  completions: AttemptLibrary['completions'],
  attempts: readonly ReturnType<typeof reviewed>[]
) {
  return packPractice({
    gameId,
    game,
    content,
    index: indexPacks(
      content,
      {
        attempts: attempts.map((entry) => entry.current),
        positions: attempts.map((entry) => entry.position),
        completions,
      },
      { owner: 'me', gameId, rulesVersion: game.rulesVersion }
    ),
    day: 100,
    dailyId: row('B3').id,
  });
}

test('practice prioritizes unfinished replays, then due scores and older ties across packs', () => {
  const scores = [
    scored('A1', 1),
    scored('A2', 2),
    scored('B1', 2),
    scored('B2', 3),
  ];
  const fresh = reviewed('A1', 0);
  const due = reviewed('A2', 3);
  const older = reviewed('B1', 5);
  const week = reviewed('B2', 7);
  const next = (...attempts: ReturnType<typeof reviewed>[]) =>
    review(scores, attempts)?.next;
  const active = next(reviewed('B2', 0, 'start'), fresh, due, older);
  expect(active?.puzzle.id).toBe(row('B2').id);
  expect(active?.resume).toBe(true);
  expect(next(fresh, due, older, week)?.puzzle.id).toBe(row('B1').id);
  expect(next(fresh, due, week)?.puzzle.id).toBe(row('A2').id);
  expect(next(fresh, reviewed('A2', 2), week)?.puzzle.id).toBe(row('B2').id);
  expect(next(reviewed('A1', 1), due, week)?.puzzle.id).toBe(row('A1').id);
});

test('practice counts only distinct scored puzzles of the player, including the daily without suggesting it', () => {
  const scores = [
    scored('B3', 1),
    scored('A1', 2),
    scored('A1', 2),
    { ...scored('A2', 1), owner_id: 'other' },
    { ...scored('B1', 1), deleted_at: 'removed' },
    scored('A3', 5),
    completion(row('B2')),
  ];
  expect(review(scores, [])).toBeNull();
  const practice = review(scores, [reviewed('A1', 2)]);
  expect(practice?.next.puzzle.id).toBe(row('A1').id);
  expect(practice?.next.pack.id).toBe(a.id);
  expect(practice?.earned).toBe(3);
  expect(practice?.total).toBe(6);
  expect(practice?.next.daysSince).toBe(2);
  expect(review([scored('A1', 3)], [])).toBeNull();
  expect(review([], [reviewed('A1', 0, 'start')])).toBeNull();
});

test('practice waits for the latest replay position even when the original solve is loaded', () => {
  const replay = reviewed('A1', 1, 'start');
  const solve = reviewed('A1', 14);
  const credit = {
    ...scored('A1', 1),
    attempt_id: 'original',
    position_id: 'original-position',
  };
  const original = {
    current: {
      ...solve.current,
      id: credit.attempt_id,
      current_position_id: credit.position_id,
    },
    position: {
      ...solve.position,
      attempt_id: credit.attempt_id,
      id: credit.position_id,
    },
  };
  expect(
    review([credit], [{ ...replay, position: original.position }, original])
  ).toBeNull();
  expect(review([credit], [original, replay])?.next.resume).toBe(true);
});

test('the weekly review follows the most recent replay across UTC midnight', () => {
  const score = [scored('A1', 3)];
  const played = reviewed('A1', 7);
  const at = (updated_at: string) =>
    review(score, [
      {
        ...played,
        current: { ...played.current, updated_at },
      },
    ]);
  expect(at('1970-04-05T00:59:59.999+01:00')?.next.daysSince).toBe(7);
  expect(at('1970-04-05T01:00:00.000+01:00')).toBeNull();
  expect(at('invalid')).toBeNull();
});

test('credit changes update only affected packs while moderation still refreshes titles', () => {
  createRoot((dispose) => {
    const [play, setPlay] = createSignal<AttemptLibrary>(
      { attempts: [], positions: [], completions: [] },
      { ownedWrite: true }
    );
    const [hidden, hide] = createSignal(false, { ownedWrite: true });
    const lists = useLibraryLists(
      {
        content: () => content,
        play,
        pages: {
          published: { documents: () => [] },
          owned: { limit: () => 1 },
          attempts: { limit: () => 1 },
        },
      },
      {
        game,
        gameId,
        myId: () => 'me',
        text: {
          title: (entry) =>
            hidden() ? 'Hidden' : (storedText(entry?.title) ?? ''),
          description: () => '',
        },
      }
    );
    const before = lists.bundled();
    setPlay({ ...play(), completions: [completion(row('A1'))] });
    flush();
    const after = lists.bundled();
    expect(after[0]?.progress?.completed).toBe(1);
    expect(after[1]).toBe(before[1]);
    setPlay({ ...play(), completions: [] });
    flush();
    expect(lists.bundled()[0]?.progress?.completed).toBe(0);
    expect(lists.bundled()[1]).toBe(before[1]);
    hide(true);
    flush();
    expect(lists.bundled()[1]?.title).toBe('Hidden');
    dispose();
  });
});

// regression: pack-cards-grow-when-their-puzzles-arrive
test('a pack card reads the same before and after its puzzles arrive', () => {
  const arriving = {
    ...content,
    revisions: content.revisions.filter((entry) => entry.kind === 'pack'),
  };
  const cards = (play: AttemptLibrary, library: PuzzlePacksLibrary) => {
    renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <ContentPlayPacksView
          view={{ ...VIEW, published: [], bundledPacks: packs(play, library) }}
        />
      </TaskContext>
    ));
    flush();
    const read = [a, b].map((pack) => {
      const card = screen.getByTestId(`content-bundled-${pack.document_id}`);
      return {
        solved: card.querySelector('[data-testid="content-pack-solved"]')
          ?.textContent,
        bar: card.querySelector('[role="progressbar"]') !== null,
      };
    });
    cleanup();
    return read;
  };
  const unplayed = { attempts: [], completions: [], positions: [] };
  const underway = {
    attempts: [attempt(b, 'B2', 1)],
    completions: [completion(row('A1')), completion(row('A3'))],
    positions: [],
  };
  const untouched = { solved: '3 puzzles', bar: false };
  expect(cards(unplayed, arriving)).toEqual([untouched, untouched]);
  expect(cards(unplayed, content)).toEqual([untouched, untouched]);
  const started = [
    { solved: '2 of 3 solved', bar: true },
    { solved: '0 of 3 solved', bar: true },
  ];
  expect(cards(underway, arriving)).toEqual(started);
  expect(cards(underway, content)).toEqual(started);
});
