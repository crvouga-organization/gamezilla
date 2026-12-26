import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  type ContentAttemptPack,
  PuzzlePackStageScreenView,
} from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import type { PuzzlePacksHomeScreenViewProps } from '@product/game-puzzle-client/puzzle-packs-home-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { StageProviders } from './puzzle-practice/puzzle-feed/puzzle-feed-stage-providers';
import {
  renderPlace,
  VIEW,
} from './puzzle-practice/puzzle-packs/puzzle-packs-library-fixtures';

afterEach(cleanup);

type Place = PuzzlePacksHomeScreenViewProps['place'];

const SIGN_IN = {
  subject: 'permission',
  title: 'Sign in to create puzzles',
  action: { label: 'Sign in', onPress: () => undefined },
  dataSet: { testid: 'create-denial' },
} as const;

const NOTHING = {
  bundledPacks: [],
  published: [],
  drafts: [],
  attempts: [],
  playtests: [],
} as const;

function progress(
  pack: ContentAttemptPack | null,
  state: { complete: boolean; playtest?: boolean; onReturn?: () => void }
): void {
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <PuzzlePackStageScreenView
        status="ready"
        place={{ screen: 'progress' }}
        onOpen={() => undefined}
        attempt={{
          id: 'attempt-1',
          sourceId: 'revision-1',
          packRevisionId: null,
          title: 'Two crates',
          difficulty: 'Easy',
          description: 'Push each crate onto a goal.',
        }}
        pack={pack}
        playtest={state.playtest ?? false}
        saving={false}
        changeError={null}
        complete={state.complete}
        packComplete={false}
        rulesChanged={false}
        unopenable={false}
        player={<Observation>board</Observation>}
        controls={<Observation>controls</Observation>}
        onRetryChange={() => undefined}
        onReturnToLibrary={state.onReturn ?? (() => undefined)}
      />
    </StageProviders>
  ));
}

test('a pack not started yet says how big it is, a started one how far along', () => {
  const [starter] = VIEW.bundledPacks;
  if (starter === undefined) throw new Error('fixture pack is missing');
  renderPlace('packs', {
    bundledPacks: [
      starter,
      {
        ...starter,
        id: 'bundled-r2',
        document_id: 'bundled-2',
        progress: { completed: 0, total: 12 },
      },
      {
        ...starter,
        id: 'bundled-r3',
        document_id: 'bundled-3',
        progress: { completed: 0, total: 1 },
      },
    ],
  });
  const solved = (id: string) =>
    screen
      .getByTestId(`content-bundled-${id}`)
      .querySelector('[data-testid="content-pack-solved"]');
  expect(solved('bundled-1')?.textContent).toBe('2 of 5 solved');
  expect(solved('bundled-2')?.textContent).toBe('12 puzzles');
  expect(solved('bundled-3')?.textContent).toBe('1 puzzle');
  expect(
    screen
      .getByTestId('content-bundled-bundled-2')
      .querySelector('[role="progressbar"]')
  ).toBeNull();
  expect(
    screen
      .getByTestId('content-bundled-bundled-1')
      .querySelector('[role="progressbar"]')
  ).not.toBeNull();
});

test('an empty Play screen leads to building the first puzzle', () => {
  const opened: Place[] = [];
  renderPlace('packs', { ...NOTHING, onOpen: (place) => opened.push(place) });
  fireEvent.click(screen.getByTestId('content-library-build-first'));
  expect(opened).toEqual([{ screen: 'creations' }]);
  cleanup();
  renderPlace('packs', { ...NOTHING, createDenial: SIGN_IN });
  expect(screen.queryByTestId('content-library-build-first')).toBeNull();
  expect(document.body.textContent).toContain('No published puzzles yet');
});

test('an empty history leads to play and shows no zero figures', () => {
  const opened: Place[] = [];
  renderPlace('history', {
    ...NOTHING,
    onOpen: (place) => opened.push(place),
  });
  expect(document.body.textContent).not.toContain('Packs finished');
  expect(screen.queryByRole('searchbox')).toBeNull();
  fireEvent.click(screen.getByTestId('content-history-play'));
  expect(opened).toEqual([{ screen: 'packs' }]);
  cleanup();
  renderPlace('history');
  expect(document.body.textContent).toContain('Packs finished');
  expect(screen.queryByTestId('content-history-play')).toBeNull();
});

test('an empty playtests list leads to the drafts a playtest starts from', () => {
  const opened: Place[] = [];
  renderPlace('playtests', {
    ...NOTHING,
    onOpen: (place) => opened.push(place),
  });
  fireEvent.click(screen.getByTestId('content-playtests-drafts'));
  expect(opened).toEqual([{ screen: 'creations' }]);
});

test('Build asks for sign-in once when creating and listing need the same', () => {
  const personal = { ...SIGN_IN, dataSet: { testid: 'personal-denial' } };
  renderPlace('creations', { createDenial: SIGN_IN, personalDenial: personal });
  expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
  expect(screen.queryByTestId('personal-denial')).toBeNull();
  cleanup();
  renderPlace('creations', {
    personalDenial: {
      ...personal,
      action: { label: 'Reconnect', onPress: () => undefined },
    },
  });
  expect(screen.getByTestId('personal-denial').textContent).toContain(
    'Reconnect'
  );
});

test('Progress says how much of the pack is completed', () => {
  progress(
    {
      title: 'Warehouse basics',
      position: 2,
      total: 4,
      solved: 1,
      segments: ['done', 'current', 'open', 'open'],
    },
    { complete: false }
  );
  expect(screen.getByTestId('puzzle-attempt-pack-solved').textContent).toBe(
    '1 of 4 solved'
  );
  const bar = screen
    .getByTestId('puzzle-attempt-pack-track')
    .querySelector('[role="progressbar"]');
  expect(bar?.getAttribute('aria-label')).toBe('Puzzle 2 of 4');
  expect(bar?.querySelectorAll('[data-state]')).toHaveLength(4);
  cleanup();
  progress(
    { title: 'Warehouse basics', position: 2, total: 4 },
    { complete: false }
  );
  expect(screen.queryByTestId('puzzle-attempt-pack-solved')).toBeNull();
});

test('a solved puzzle outside a pack leads on to more puzzles', () => {
  const onReturn = mock(() => undefined);
  progress(null, { complete: true, onReturn });
  fireEvent.click(screen.getByTestId('content-more-puzzles'));
  expect(onReturn).toHaveBeenCalledTimes(1);
  cleanup();
  progress(null, { complete: false });
  expect(screen.queryByTestId('content-more-puzzles')).toBeNull();
  cleanup();
  progress(null, { complete: true, playtest: true });
  expect(screen.queryByTestId('content-more-puzzles')).toBeNull();
  cleanup();
  progress(
    { title: 'Warehouse basics', position: 2, total: 4 },
    { complete: true }
  );
  expect(screen.queryByTestId('content-more-puzzles')).toBeNull();
});
