import { expect, test } from 'bun:test';
import type { GameClientRegistration } from '@libs/game-menu-client-ts/game-client';
import { GAME_CLIENT_DEFINITIONS } from '@libs/games-client-ts/game-plugins.client';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import type { SpeakingAvatarSpeaker } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { practiceControls, previewWallWithKeyboard } from './lesson-controls';
import { mountMenu } from './lesson-menu';
import { memoryProgress } from './lesson-progress-fixture';
import { present } from './present-value';

// regression: quoridor-how-to-play-only-text
test.each(GAME_CLIENT_DEFINITIONS.map((game) => [game.id, game] as const))(
  '%s offers guided lessons and skill checks, replays cleanly, and returns to its syllabus',
  async (id, game) => {
    const definition = GAME_DEFINITIONS.find((entry) => entry.id === id);
    await definition?.turnGame?.rules.prepare?.();
    const lesson = present(game.lesson, `${id} lesson`);
    expect(lesson.some((step) => step.challenge === undefined)).toBe(true);
    expect(lesson.some((step) => step.challenge !== undefined)).toBe(true);
    expect(
      lesson.every((step) => (step.explanation?.().trim().length ?? 0) > 0)
    ).toBe(true);
    expect(new Set(lesson.map((step) => step.id)).size).toBe(lesson.length);
    const ui = mountMenu(game);
    try {
      await ui.launch();
      await ui.get('game-choice-how-to-play').tap();
      await ui.get('practice-lesson-1').tap();
      const actions = practiceControls[id];
      expect(actions?.length).toBe(lesson.length);
      // regression: lesson-read-before-deferred-board-loads
      await ui.get('practice-prompt').wait('visible');
      const first = await ui.get('practice-prompt').text();
      expect(first).toBeTruthy();
      for (const action of present(actions, 'actions')) {
        expect(await ui.get('practice-next').isVisible()).toBe(false);
        await ui.get('practice-details').tap();
        expect(await ui.get('practice-explanation').isVisible()).toBe(true);
        await ui.get('practice-details-close').tap();
        await action(ui);
        await ui.get('practice-complete-dialog').wait('visible');
        await ui.get('practice-next').tap();
      }
      expect(await ui.get('practice-lesson-1').attribute('data-state')).toBe(
        'done'
      );
      expect(await ui.get('practice-course-complete').isVisible()).toBe(true);
      await ui.get('practice-lesson-1').tap();
      expect(await ui.get('practice-prompt').text()).toBe(first);
      expect(await ui.get('practice-next').isVisible()).toBe(false);
      await ui.get('practice-syllabus').key('enter');
      expect(await ui.get('practice-lesson-1').isVisible()).toBe(true);
    } finally {
      await ui.close();
    }
  },
  45_000
);

// regression: quoridor-lesson-wall-controls
test('retrying a Quoridor wall discards the preview and lets the player place it', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'quoridor'),
    "GAME_CLIENT_DEFINITIONS.find( (client) => client.id === 'quoridor' )"
  );
  const ui = mountMenu(game);
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-lesson-1').tap();
    await ui.get('practice-board-action-e2').wait('enabled');
    await ui.get('practice-board-action-e2').key('enter');
    await ui.get('practice-next').tap();
    await previewWallWithKeyboard(ui);
    expect(await ui.get('practice-board-wall-commit').isVisible()).toBe(true);
    await ui.get('practice-retry').tap();
    expect(await ui.get('practice-board-wall-commit').isVisible()).toBe(false);
    expect(await ui.get('practice-prompt').text()).toContain(
      'gap above the right half of d6'
    );
    expect(await ui.get('practice-next').isVisible()).toBe(false);
    await previewWallWithKeyboard(ui);
    await ui.get('practice-board-wall-commit').key('enter');
    for (const cell of ['d6', 'e6']) {
      expect(
        await ui.get(`practice-board-action-${cell}`).attribute('data-edge-top')
      ).toBe('true');
    }
    await ui.get('practice-next').key('enter');
    expect(await ui.get('practice-prompt').text()).toContain('Move to e9');
  } finally {
    await ui.close();
  }
});

type LessonUi = ReturnType<typeof mountMenu>;
type SpokenLine = () => { text: string; enabled: boolean };

async function playGuidedKnight(ui: LessonUi, speech: SpokenLine) {
  await ui.launch();
  await ui.get('game-choice-how-to-play').tap();
  await ui.get('practice-lesson-3').tap();
  await ui.get('practice-prompt').wait('visible');
  expect(speech().text).toContain('Knights jump');
  await ui.get('practice-board-square-b1').key('enter');
  expect(speech().text).toContain('Start with the piece on g1');
  await ui.get('practice-board-square-c3').key('enter');
  expect(speech().text).toContain('Try again');
  expect(await ui.get('practice-next').isVisible()).toBe(false);
  await ui.get('practice-board-square-g1').key('enter');
  expect(speech().text).toContain('Now select f3');
  await ui.get('practice-prompt-settings').tap();
  await ui.get('companion-mute').tap();
  await ui.get('companion-settings-close').tap();
  expect(speech().enabled).toBe(false);
  await ui.get('practice-board-square-f3').key('enter');
  expect(speech().text).toContain('Your knight jumped');
  await ui.get('practice-syllabus').tap();
}

async function playKnightFork(ui: LessonUi, speech: SpokenLine) {
  await ui.get('practice-lesson-9').tap();
  expect(await ui.get('practice-hint').isVisible()).toBe(true);
  expect(speech().text).toContain('attacks Black’s queen and rook');
  await ui.get('practice-hint').tap();
  expect(await ui.get('practice-hint').isVisible()).toBe(false);
  expect(speech().text).toContain('Capture f7 with the knight on g5');
  await ui.get('practice-board-square-g5').key('enter');
  await ui.get('practice-board-square-f7').key('enter');
  expect(await ui.get('practice-next').isVisible()).toBe(false);
  expect(speech().text).toContain('Capture the rook on h8');
  await ui.get('practice-board-square-f7').key('enter');
  await ui.get('practice-board-square-h8').key('enter');
  expect(speech().text).toContain('You won the rook');
  expect(await ui.get('practice-next').isVisible()).toBe(true);
}

async function expectRememberedLessons(
  game: GameClientRegistration,
  kv: KvImplInMemory,
  saved: ReadonlySet<string>
) {
  const reopened = mountMenu(game, {
    kv,
    progress: memoryProgress([...saved]).progress,
  });
  try {
    await reopened.launch();
    await reopened.get('game-choice-how-to-play').tap();
    expect(
      await reopened.get('practice-lesson-3').attribute('data-state')
    ).toBe('done');
    expect(
      await reopened.get('practice-lesson-9').attribute('data-state')
    ).toBe('done');
    expect(
      await reopened.get('practice-lesson-1').attribute('data-state')
    ).not.toBe('done');
  } finally {
    await reopened.close();
  }
}

test('the chess companion guides piece selection, reveals skill-check hints on demand, runs multi-move forks, and remembers finished lessons', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'chess'),
    'chess'
  );
  const kv = new KvImplInMemory();
  const store = memoryProgress();
  let speech: Parameters<SpeakingAvatarSpeaker>[0] = () => ({
    text: '',
    enabled: false,
  });
  const ui = mountMenu(game, {
    speaker: (args) => {
      speech = args;
      return { isLoading: () => false, isSpeaking: () => false };
    },
    kv,
    progress: store.progress,
  });
  try {
    await playGuidedKnight(ui, () => speech());
    await playKnightFork(ui, () => speech());
  } finally {
    await ui.close();
  }
  await expectRememberedLessons(game, kv, store.saved);
});

test('connect-four retries a refuted drop, confirms a forced win and restores challenge progress', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'connect-four'),
    'connect-four'
  );
  const store = memoryProgress();
  const cues: GameCue[] = [];
  const ui = mountMenu(game, {
    progress: store.progress,
    onCue: (cue) => cues.push(cue),
  });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-lesson-9').tap();
    await ui.get('practice-board-column-1').tap();
    await ui
      .get('practice-prompt')
      .expect.text('Yellow could win in column 4', { exact: false });
    expect(cues).toContain('puzzle-wrong');
    await ui.get('practice-hint').tap();
    expect(cues).toContain('puzzle-hint');
    await ui.get('practice-board-column-4').tap();
    await ui.get('practice-board-column-7').tap();
    expect(store.saved.size).toBe(0);
    await ui.get('practice-board-column-7').tap();
    await ui.get('practice-complete-dialog').wait('visible');
    expect(cues).toContain('puzzle-solved');
    expect([...store.saved]).toEqual(['edge-finish']);
    expect(store.progress.reviewStatus?.('edge-finish')).toBe('assisted');
  } finally {
    await ui.close();
  }
  const reopened = mountMenu(game, {
    progress: memoryProgress([...store.saved]).progress,
  });
  try {
    await reopened.launch();
    await reopened.get('game-choice-how-to-play').tap();
    expect(
      await reopened.get('practice-lesson-9').attribute('data-state')
    ).toBe('done');
    expect(
      await reopened.get('practice-lesson-8').attribute('data-state')
    ).not.toBe('done');
  } finally {
    await reopened.close();
  }
});

test('game lessons play board sounds and game cues on moves and completion', async () => {
  const connectFour = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'connect-four'),
    'connect-four'
  );
  const cues: GameCue[] = [];
  const connectFourUi = mountMenu(connectFour, {
    onCue: (cue) => cues.push(cue),
  });
  try {
    await connectFourUi.launch();
    await connectFourUi.get('game-choice-how-to-play').tap();
    await connectFourUi.get('practice-lesson-1').tap();
    await connectFourUi.get('practice-prompt').wait('visible');
    await connectFourUi.get('practice-board-column-4').tap();
    await connectFourUi.get('practice-complete-dialog').wait('visible');
    expect(cues).toContain('drop');
    expect(cues).toContain('land');
    expect(cues).toContain('puzzle-solved');
  } finally {
    await connectFourUi.close();
  }

  const chess = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'chess'),
    'chess'
  );
  const chessAudio = createInMemoryAudioPlaybackPort();
  const chessCues: GameCue[] = [];
  const chessUi = mountMenu(chess, {
    audio: chessAudio,
    onCue: (cue) => chessCues.push(cue),
  });
  try {
    await chessUi.launch();
    await chessUi.get('game-choice-how-to-play').tap();
    await chessUi.get('practice-lesson-1').tap();
    await chessUi.get('practice-prompt').wait('visible');
    const playsBefore = chessAudio.playedSources().length;
    await chessUi.get('practice-board-square-e2').key('enter');
    await chessUi.get('practice-board-square-e4').key('enter');
    await chessUi.get('practice-complete-dialog').wait('visible');
    const playsAfter = chessAudio.playedSources().length;
    expect(playsAfter).toBeGreaterThan(playsBefore);
    expect(chessCues).toContain('puzzle-solved');
  } finally {
    await chessUi.close();
  }
});

test('Quoridor Hill compares all four routes and lets South rewind a complete round', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'quoridor-hill'),
    'Quoridor Hill'
  );
  const ui = mountMenu(game);
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-lesson-7').tap();
    await ui.get('compare-routes').tap();
    await ui.get('route-2').tap();
    await ui.get('practice-board-coordinates').key('enter');
    await ui.get('practice-board-mode-h').tap();
    await ui.get('practice-board-action-e5h').tap();
    expect(await ui.get('route-2').text()).toContain('2→6');
    expect(await ui.get('route-3').text()).not.toContain('→');
    await ui.get('practice-board-action-f5h').tap();
    await ui.get('practice-board-wall-undo').tap();
    expect(await ui.get('route-2').text()).toContain('2→6');
    await ui.get('practice-board-wall-commit').tap();
    await ui.get('practice-next').tap();
    await ui.get('practice-board-coordinates').key('enter');
    await ui.get('practice-board-mode-v').tap();
    await ui.get('practice-board-action-d5v').tap();
    await ui.get('practice-board-wall-commit').tap();
    await ui.get('undo-round').tap();
    expect(await ui.get('undo-round').isVisible()).toBe(false);
    expect(
      await ui.get('practice-board-action-d5').attribute('data-edge-right')
    ).toBe('false');
  } finally {
    await ui.close();
  }
});

test('finishing the last lesson first revisits the missing lesson before returning to the syllabus', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'chess'),
    'chess'
  );
  const lesson = present(game.lesson, 'chess lesson');
  const saved = lesson.slice(0, -1).filter((_, index) => index !== 2);
  const store = memoryProgress(saved.map((step) => step.id));
  const ui = mountMenu(game, { progress: store.progress });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get(`practice-lesson-${lesson.length}`).tap();
    await ui.get('practice-prompt').wait('visible');
    await present(practiceControls['chess']?.at(-1), 'last chess lesson')(ui);
    await ui.get('practice-next').expect.text('Next lesson');
    await ui.get('practice-next').tap();
    await ui.get('practice-board-square-g1').key('enter');
    await ui.get('practice-board-square-f3').key('enter');
    await ui.get('practice-next').expect.text('View syllabus');
    await ui.get('practice-next').tap();
    await ui.get('practice-course-complete').wait('visible');
    expect(store.saved.size).toBe(lesson.length);
  } finally {
    await ui.close();
  }
});

test.each(GAME_CLIENT_DEFINITIONS.map((game) => [game.id, game] as const))(
  '%s skill check with a hint enters review until solved unaided',
  async (id, game) => {
    await GAME_DEFINITIONS.find(
      (entry) => entry.id === id
    )?.turnGame?.rules.prepare?.();
    const lesson = present(game.lesson, id);
    const index = lesson.findIndex((step) => step.challenge);
    const check = present(lesson[index], 'first skill check');
    const solve = present(practiceControls[id]?.[index], 'solution');
    const store = memoryProgress();
    const ui = mountMenu(game, { progress: store.progress });
    try {
      await ui.launch();
      await ui.get('game-choice-how-to-play').tap();
      const row = ui.get('practice-lesson-' + (index + 1));
      await row.tap();
      await ui.get('practice-hint').tap();
      await solve(ui);
      await ui.get('practice-complete-dialog').wait('visible');
      await ui.get('practice-retry').expect.text('Retry without hints');
      await ui.get('practice-syllabus').tap();
      await row.expect.text('Review again', { exact: false });
      expect(store.progress.reviewStatus?.(check.id)).toBe('assisted');
      await ui.get('practice-review').tap();
      await ui.get('practice-hint').expect.visible();
      await solve(ui);
      await ui.get('practice-complete-dialog').wait('visible');
      await ui.get('practice-syllabus').tap();
      await row.expect.text('Solved unaided', { exact: false });
      expect(store.progress.reviewStatus?.(check.id)).toBe('clean');
      expect(store.saved.size).toBe(1);
      expect(await ui.get('practice-review').isVisible()).toBe(false);
    } finally {
      await ui.close();
    }
  },
  45_000
);

test('connect-four lets players solve every extra defense without finishing the course lesson', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'connect-four'),
    'connect-four'
  );
  const store = memoryProgress();
  const ui = mountMenu(game, {
    progress: store.progress,
    viewport: { width: 390, height: 844 },
  });
  const moves = [
    'p6',
    '7',
    'p9',
    '3',
    'p5',
    '5',
    '6',
    '4',
    'p4',
    '5',
    'p6',
    '7',
    'p6',
    '3',
    '4',
    '3',
    'p7',
    '2',
  ];
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-lesson-12').tap();
    await ui.get('practice-series').tap();
    await ui.get('series-board-column-4').tap();
    await ui
      .get('series-prompt')
      .expect.text('drop in column 8', { exact: false });
    for (const [index, move] of moves.entries()) {
      if (index > 0) await ui.get('series-next').tap();
      await ui.get('series-help').expect.text('Show hint');
      if (move.startsWith('p')) await ui.get('series-board-pop').tap();
      await ui.get('series-board-column-' + move.slice(-1)).tap();
      await ui.get('series-help').expect.text('Try again');
    }
    await ui.get('series-close').tap();
    expect(store.saved.size).toBe(0);
    await ui.get('practice-board-column-4').tap();
    await ui.get('practice-complete-dialog').wait('visible');
    expect([...store.saved]).toEqual(['connect-five-gap']);
  } finally {
    await ui.close();
  }
});

test('hearts Spot practice explains a lower discard and guides the second decision', async () => {
  const game = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'hearts'),
    'hearts'
  );
  const store = memoryProgress();
  const ui = mountMenu(game, {
    progress: store.progress,
    viewport: { width: 390, height: 844 },
  });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-lesson-7').tap();
    const prompt = ui.get('practice-prompt');
    await ui.get('practice-board-card-JH').tap();
    await prompt.expect.text('11 points', { exact: false });
    await prompt.expect.text('14 points', { exact: false });
    await ui.get('practice-board-card-AH').tap();
    await prompt.expect.text('39 points', { exact: false });
    expect(store.saved.size).toBe(0);
    expect(await prompt.text()).not.toContain('eight of hearts');
    await ui.get('practice-hint').tap();
    await prompt.expect.text('Play the eight of hearts', { exact: false });
    await ui.get('practice-board-card-3H').tap();
    await prompt.expect.text('8♥', { exact: false });
    await ui.get('practice-board-card-8H').tap();
    await ui.get('practice-complete-dialog').wait('visible');
    expect(store.progress.reviewStatus?.('spot-hearts')).toBe('assisted');
  } finally {
    await ui.close();
  }
});

test.each(GAME_CLIENT_DEFINITIONS.map((game) => [game.id, game] as const))(
  '%s offers course settings on its syllabus to reset completed progress',
  async (id, game) => {
    const lesson = present(game.lesson, `${id} lesson`);
    const store = memoryProgress(lesson.map((step) => step.id));
    const ui = mountMenu(game, { progress: store.progress });
    try {
      await ui.launch();
      await ui.get('game-choice-how-to-play').tap();
      await ui.get('practice-course-complete').wait('visible');
      await ui.get('practice-settings').tap();
      await ui.get('practice-settings-surface').wait('visible');
      await ui.get('practice-reset-progress').tap();
      await ui.get('practice-reset-confirm').tap();
      await ui.get('practice-reset-dismiss').tap();
      await ui.get('practice-continue').wait('visible');
      expect(store.saved.size).toBe(0);
      expect(
        await ui.get('practice-lesson-1').attribute('data-state')
      ).not.toBe('done');
    } finally {
      await ui.close();
    }
  }
);
