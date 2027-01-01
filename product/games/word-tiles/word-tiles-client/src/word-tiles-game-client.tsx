import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  defineGameClient,
  type GameClientPresentation,
} from '@product/game-menu-client/game-client';
import {
  wordTilesCues,
  wordTilesPuzzleCues,
} from '@product/word-tiles-shared/word-tiles-cues';
import {
  wordTiles3GameShared,
  wordTiles4GameShared,
  wordTilesGameShared,
} from '@product/word-tiles-shared/word-tiles-game';
import { winningSeats } from '@product/word-tiles-shared/word-tiles-play';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import { readPuzzle } from '@product/word-tiles-shared/word-tiles-puzzle';
import { prepareWordTiles } from '@product/word-tiles-shared/word-tiles-rules';
import type { WordTilesSeatCount } from '@product/word-tiles-shared/word-tiles-ruleset';
import { wordTilesCompanionTip } from './word-tiles-companion';
import { DeferredWordTilesBoard, wordTilesFrame } from './word-tiles-frame';
import { preloadWordTilesLesson, wordTilesLesson } from './word-tiles-lesson';
import { seatName } from './word-tiles-panels';
import {
  explainWordTilesHint,
  initialWordTilesPuzzle,
  wordTilesPuzzleStatus,
} from './word-tiles-puzzle-turn-status';
import { wordTilesSettings } from './word-tiles-settings';

const WordTilesPuzzleEditor = deferredComponent(
  () => import('./word-tiles-puzzle-editor'),
  'WordTilesPuzzleEditor'
);
const WordTilesPuzzlePlayer = deferredComponent(
  () => import('./word-tiles-puzzle-player'),
  'WordTilesPuzzlePlayer'
);
const WordTilesPuzzlePreview = deferredComponent(
  () => import('./word-tiles-puzzle-player'),
  'WordTilesPuzzlePreview'
);

function loadWordTilesBoards() {
  return Promise.all([
    DeferredWordTilesBoard.preload(),
    prepareWordTiles(),
    preloadWordTilesLesson(),
  ]);
}

function sideLabel(side: GameSide): string {
  return seatName(['white', 'black', 'red', 'blue'].indexOf(side));
}

function sharedLead(position: string): string | undefined {
  const decoded = decodePosition(position);
  if (decoded === null || winningSeats(decoded).length < 2) return undefined;
  return decoded.ended === 'out'
    ? t`A player used their last tile with the bag empty, and the top score was shared.`
    : t`Six turns in a row scored nothing, and the top score was shared.`;
}

const presentation = (seats: WordTilesSeatCount): GameClientPresentation => ({
  canFlip: false,
  companionTip: wordTilesCompanionTip,
  companion: async () =>
    (await import('./word-tiles-review')).loadWordTilesCompanion(),
  cues: wordTilesCues,
  name: () => t`Word Tiles`,
  ruleReminder: () =>
    t`Every new word counts, including the ones that cross your play.`,
  goal: () => t`Build words on the board. The highest score wins.`,
  Board: DeferredWordTilesBoard,
  sideLabel,
  frame: wordTilesFrame(seats),
  endingDescription: (reason) =>
    reason === 'rack emptied'
      ? t`A player used their last tile with the bag empty. Everyone else's tiles count against them and go to that player.`
      : reason === 'six scoreless turns'
        ? t`Six turns in a row scored nothing. Each player's remaining tiles count against them.`
        : undefined,
  rulesDrawDescription: sharedLead,
  endingLabel: (reason) =>
    reason === 'rack emptied' ? t`rack emptied` : t`six scoreless turns`,
  timeoutDrawDescription: (side) => {
    const name = sideLabel(side);
    return t`${name} ran out of time. The game is a draw.`;
  },
});

export const wordTilesGameClient = defineGameClient({
  shared: wordTilesGameShared,
  title: 'Word Tiles',
  mode: { game: 'Word Tiles', name: '2 players' },
  caption: 'Two players. Build crossing words for points.',
  subtitle: () => (
    <Trans>Place letter tiles, cross words, score squares.</Trans>
  ),
  loadBoardAssets: () =>
    Promise.all([
      loadWordTilesBoards(),
      WordTilesPuzzlePlayer.preload(),
      WordTilesPuzzlePreview.preload(),
      WordTilesPuzzleEditor.preload(),
    ]),
  lesson: wordTilesLesson,
  settings: wordTilesSettings,
  presentation: presentation(2),
  puzzlePacks: {
    cues: wordTilesPuzzleCues,
    Player: WordTilesPuzzlePlayer,
    Preview: WordTilesPuzzlePreview,
    frame: {
      stats: { target: () => t`Target`, score: () => t`Score` },
      turnStatus: wordTilesPuzzleStatus,
      explainHint: explainWordTilesHint,
    },
    authoring: {
      Editor: WordTilesPuzzleEditor,
      initialDefinition: initialWordTilesPuzzle,
      editable: (definition) => readPuzzle(definition).valid,
    },
  },
});

export const wordTiles3GameClient = defineGameClient({
  shared: wordTiles3GameShared,
  title: 'Word Tiles for three',
  mode: { game: 'Word Tiles', name: '3 players' },
  caption: 'Three players. Build crossing words for points.',
  subtitle: () => (
    <Trans>Three racks, one board, the highest score wins.</Trans>
  ),
  loadBoardAssets: loadWordTilesBoards,
  lesson: wordTilesLesson,
  settings: wordTilesSettings,
  presentation: presentation(3),
});

export const wordTiles4GameClient = defineGameClient({
  shared: wordTiles4GameShared,
  title: 'Word Tiles for four',
  mode: { game: 'Word Tiles', name: '4 players' },
  caption: 'Four players. Build crossing words for points.',
  subtitle: () => <Trans>Four racks, one board, the highest score wins.</Trans>,
  loadBoardAssets: loadWordTilesBoards,
  lesson: wordTilesLesson,
  settings: wordTilesSettings,
  presentation: presentation(4),
});
