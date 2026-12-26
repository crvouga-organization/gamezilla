import { afterEach, beforeEach, expect, test } from 'bun:test';
import { labelInName } from '@platform/a11y-shared/name-rules';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { CountingTrack } from '@product/game-board-ui-client/diagrams';
import type { PuzzlePacksHomeScreenViewProps } from '@product/game-puzzle-client/puzzle-packs-home-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { libraryView } from './puzzle-fixture-views';
import {
  chip,
  PUBLISHED_PUZZLE,
  renderPlace,
  renderWide,
  VIEW,
} from './puzzle-practice/puzzle-packs/puzzle-packs-library-fixtures';

const observers: {
  callback: (entries: { isIntersecting: boolean }[]) => void;
}[] = [];

class RecordingObserver {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    observers.push({ callback });
  }
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: RecordingObserver,
  });
});

afterEach(cleanup);

// regression: content-library-mixed-values
test('rows lead with their board and keep kind, difficulty and status apart', () => {
  const view: Partial<PuzzlePacksHomeScreenViewProps> = {
    published: [
      { ...PUBLISHED_PUZZLE, preview: 'board-7' },
      {
        ...PUBLISHED_PUZZLE,
        id: 'revision-2',
        kind: 'pack',
        title: 'Weekend counts',
        difficulty: '',
      },
    ],
    renderPreview: (definition) => (
      <Observation testId={`preview-${definition}`}>{definition}</Observation>
    ),
  };
  renderPlace('packs', view);
  const puzzle = screen.getByTestId('content-published-revision-1');
  const thumbnail = chip(puzzle, 'content-thumbnail');
  expect(thumbnail.querySelector('[data-testid="preview-board-7"]')).not.toBe(
    null
  );
  expect(thumbnail.getAttribute('aria-hidden')).toBe('true');
  expect(chip(puzzle, 'content-chip-kind').textContent).toBe('Puzzle');
  expect(chip(puzzle, 'content-chip-difficulty').textContent).toBe('Easy');
  const pack = screen.getByTestId('content-published-revision-2');
  expect(chip(pack, 'content-thumbnail').getAttribute('data-stacked')).toBe(
    'true'
  );
  expect(chip(pack, 'content-chip-kind').textContent).toBe('Pack');
  expect(pack.querySelector('[data-testid="content-chip-difficulty"]')).toBe(
    null
  );
  const looks = [
    chip(puzzle, 'content-chip-kind'),
    chip(puzzle, 'content-chip-difficulty'),
  ].map((element) => element.getAttribute('data-intent'));
  cleanup();
  renderPlace('creations', view);
  const draft = screen.getByTestId('content-draft-draft-1');
  expect(chip(draft, 'content-chip-status').textContent).toBe('Draft');
  looks.push(chip(draft, 'content-chip-status').getAttribute('data-intent'));
  expect(new Set(looks).size).toBe(3);
});

// regression: library-pack-progress-unlabelled
// regression: library-solved-progress-contradicts
// regression: content-library-sparse-rows
test('attempts say difficulty and pack progress, and titles are never cut short', () => {
  renderPlace('history', {
    attempts: [
      {
        id: 'attempt-1',
        title: 'Thirteen without overshooting, all the way',
        completed: false,
        difficulty: 'Medium',
        pack: { title: 'Weekend counts', completed: 1, total: 3 },
      },
      { id: 'attempt-3', title: 'Count to nine', completed: false },
      {
        id: 'attempt-4',
        title: 'Count to five',
        completed: true,
        pack: { title: 'Weekend counts', completed: 1, total: 3 },
      },
    ],
  });
  const attempt = screen.getByTestId('content-attempt-attempt-1');
  expect(attempt.getAttribute('data-component')).toBe('PreviewCard');
  expect(chip(attempt, 'content-chip-difficulty').textContent).toBe('Medium');
  expect(chip(attempt, 'content-progress').textContent).toBe(
    'Pack: Weekend counts · 1\u00a0of\u00a03\u00a0solved'
  );
  const plain = screen.getByTestId('content-attempt-attempt-3');
  expect(plain.querySelector('[data-testid="content-chip-difficulty"]')).toBe(
    null
  );
  expect(plain.querySelector('[data-testid="content-progress"]')).toBe(null);
  expect(
    chip(screen.getByTestId('content-attempt-attempt-4'), 'content-progress')
      .textContent
  ).toBe('Solved · 1\u00a0of\u00a03 in Weekend counts');
  const title = attempt.querySelector('.textRowTitle');
  expect(title?.textContent).toBe('Thirteen without overshooting, all the way');
  expect(title?.className).not.toMatch(/line-clamp|truncate/);
});

test('attempts are compact rows at every width, drafts are cards', () => {
  for (const place of ['history', 'playtests'] as const) {
    renderWide(place);
    for (const grid of document.querySelectorAll(
      '[data-component="PreviewCardGrid"]'
    ))
      expect(grid.getAttribute('data-layout')).toBe('rows');
    cleanup();
  }
  renderWide('creations');
  expect(
    document
      .querySelector('[data-component="PreviewCardGrid"]')
      ?.getAttribute('data-layout')
  ).toBe('cards');
});

// regression: library-difficulty-one-blue
test('difficulty tags take distinct tints that climb with how hard', () => {
  const difficulties = ['Easy', 'Medium', 'Hard', 'Tricky'];
  renderPlace('packs', {
    published: difficulties.map((difficulty, index) => ({
      ...PUBLISHED_PUZZLE,
      id: `revision-${index}`,
      difficulty,
    })),
  });
  const intents = difficulties.map((_, index) =>
    chip(
      screen.getByTestId(`content-published-revision-${index}`),
      'content-chip-difficulty'
    ).getAttribute('data-intent')
  );
  expect(intents).toEqual(['success', 'warning', 'destructive', 'info']);
});

test('a starter pack row shows its cover and how many are solved', () => {
  renderPlace('packs', {});
  const row = screen.getByTestId('content-bundled-bundled-1');
  expect(chip(row, 'content-thumbnail').getAttribute('data-stacked')).toBe(
    'true'
  );
  expect(row.querySelector('[data-testid="content-chip-kind"]')).toBe(null);
  expect(row.textContent).toContain('Starter pack');
  expect(chip(row, 'content-pack-solved').textContent).toBe('2 of 5 solved');
  expect(row.querySelector('[role="progressbar"]')).not.toBe(null);
  expect(screen.queryByTestId('content-pack-continue')).toBeNull();
});

// regression: health-pack-progress-grows-published-cards
test('a pack keeps its solved line while progress is still unknown', () => {
  renderPlace('packs', {
    published: [
      {
        id: 'revision-pack',
        document_id: 'document-pack',
        kind: 'pack',
        title: 'Weekend counts',
        description: '',
        difficulty: '',
      },
    ],
  });
  const pack = screen.getByTestId('content-published-revision-pack');
  expect(pack.querySelector('[data-testid="content-pack-solved"]')).not.toBe(
    null
  );
});

test('over a choice of packs, the one under way leads with Continue', () => {
  const pack = (id: string, completed: number) => ({
    id,
    document_id: `doc-${id}`,
    kind: 'pack' as const,
    title: `Pack ${id}`,
    description: '',
    difficulty: '',
    progress: { completed, total: 4 },
  });
  const opened: string[] = [];
  const onOpenEdition = (id: string) => opened.push(id);
  renderPlace('packs', {
    bundledPacks: [pack('done', 4), pack('new', 0), pack('mid', 1)],
    onOpenEdition,
  });
  const onward = screen.getByTestId('content-pack-continue');
  expect(onward.textContent).toBe('Continue');
  fireEvent.click(onward);
  expect(opened).toEqual(['mid']);
  cleanup();
  renderPlace('packs', {
    bundledPacks: [pack('done', 4), pack('new', 0)],
    onOpenEdition,
  });
  expect(screen.getByTestId('content-pack-continue').textContent).toBe('Start');
  cleanup();
  renderPlace('packs', { bundledPacks: [pack('done', 4), pack('done2', 4)] });
  expect(screen.queryByTestId('content-pack-continue')).toBeNull();
});

// regression: health-journeys-freeze-drawing-every-pack-board
test('a list of boards draws one board at a time, so no frame freezes the page', () => {
  const { clock, timers } = createHarnessClock();
  const frames: ((time: number) => void)[] = [];
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => frames.push(callback),
    cancel: () => undefined,
  };
  const drawn: string[] = [];
  const names = ['one', 'two', 'three', 'four'];
  const packs = names.map((name) => ({
    id: `pack-${name}`,
    document_id: `document-${name}`,
    kind: 'pack' as const,
    title: name,
    description: '',
    difficulty: '',
    preview: `board-${name}`,
  }));
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        {libraryView({
          ...VIEW,
          bundledPacks: packs,
          published: [],
          renderPreview: (definition) => {
            drawn.push(definition);
            return <Observation testId={`preview-${definition}`} />;
          },
        })}
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  expect(drawn).toEqual([]);
  for (const run of frames.splice(0)) run(clock.now());
  const perMillisecond: number[] = [];
  for (let elapsed = 0; elapsed <= 1000; elapsed += 1) {
    const before = drawn.length;
    clock.advance(1);
    flush();
    perMillisecond.push(drawn.length - before);
  }
  expect(Math.max(...perMillisecond)).toBe(1);
  expect(drawn).toEqual(names.map((name) => `board-${name}`));
});

test('a counting puzzle preview keeps its opening control named by the title and details', () => {
  renderPlace('packs', {
    published: [{ ...PUBLISHED_PUZZLE, preview: 'target:7' }],
    renderPreview: () => <CountingTrack target={7} testId="counting-preview" />,
  });
  const card = screen.getByTestId('content-published-revision-1');
  const preview = screen.getByTestId('counting-preview');
  expect(preview.getAttribute('aria-label')).toBe('Count from 0 to 7');
  expect(preview.querySelector('[data-piece="counter"]')?.textContent).toBe(
    '0'
  );
  expect(labelInName.applicable(card)).toBe(true);
  expect(labelInName.passes(card)).toBe(true);
  expect(
    screen.getByRole('button', {
      name: 'Count to 7 from 0 Count to seven Puzzle Easy',
    })
  ).toBe(card);
});
