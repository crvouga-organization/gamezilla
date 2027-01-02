import type { GameCues } from '@platform/turn-game-shared/game-cue';
import type { GameSetupPreset } from '@platform/turn-game-shared/game-frame';
import type { GameStudyProps } from '@platform/turn-game-shared/game-presentation';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type { PuzzleFeedClient } from '@product/game-puzzle-client/puzzle-feed-client';
import type { PuzzlePacksClient } from '@product/game-puzzle-client/puzzle-packs-client';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import { defineCapability } from '@product/spaces-shared/capability';
import type { SpaceModeNavigation } from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import type { GameSettings } from './game-settings';

export const GAME_CAPABILITY_ID = {
  matchmaking: 'matchmaking',
  vsHuman: 'vs-human',
  vsBot: 'vs-bot',
  tournaments: 'tournaments',
  puzzlePacks: 'puzzle-packs',
  puzzleBuild: 'puzzle-build',
  puzzleFeed: 'puzzle-feed',
  dailyPuzzle: 'daily-puzzle',
  history: 'history',
  study: 'study',
  lesson: 'lesson',
  settings: 'settings',
} as const;

type MatchmakingFacet = {
  readonly gameId: string;
};

type VsHumanFacet = {
  readonly gameId: string;
};

type VsBotFacet = {
  readonly gameId: string;
  readonly requiresConnection: boolean;
  readonly presets?: readonly GameSetupPreset[] | undefined;
  readonly presetChanges?:
    | ((preset: GameSetupPreset) => readonly GameSessionInput[])
    | undefined;
};

type TournamentsFacet = {
  readonly gameId: string;
};

type PuzzlePacksFacet = {
  readonly content: PuzzlePacks;
  readonly client: PuzzlePacksClient;
};

type PuzzleFeedFacet = {
  readonly client: PuzzleFeedClient;
};

type DailyPuzzleRenderProps = {
  readonly gameId: string;
  readonly title: string;
  readonly navigation: SpaceModeNavigation;
};

export type DailyPuzzleFacet = {
  readonly Render: (props: DailyPuzzleRenderProps) => JSX.Element;
};

type HistoryRenderProps = {
  readonly gameId: string;
  readonly title: string;
  readonly navigation: SpaceModeNavigation;
};

export type HistoryFacet = {
  readonly Render: (props: HistoryRenderProps) => JSX.Element;
};

type StudyFacet = {
  readonly Component: (props: GameStudyProps) => JSX.Element;
};

export type LessonFacet = {
  readonly lesson: GameLesson;
  readonly summary: () => JSX.Element;
  readonly cues?: GameCues | undefined;
  readonly easyBot: boolean;
};

type SettingsFacet = {
  readonly settings: GameSettings;
};

export const GAME_CAPABILITY = {
  matchmaking: defineCapability<MatchmakingFacet>(
    GAME_CAPABILITY_ID.matchmaking
  ),
  vsHuman: defineCapability<VsHumanFacet>(GAME_CAPABILITY_ID.vsHuman),
  vsBot: defineCapability<VsBotFacet>(GAME_CAPABILITY_ID.vsBot),
  tournaments: defineCapability<TournamentsFacet>(
    GAME_CAPABILITY_ID.tournaments
  ),
  puzzlePacks: defineCapability<PuzzlePacksFacet>(
    GAME_CAPABILITY_ID.puzzlePacks
  ),
  puzzleBuild: defineCapability<PuzzlePacksFacet>(
    GAME_CAPABILITY_ID.puzzleBuild
  ),
  puzzleFeed: defineCapability<PuzzleFeedFacet>(GAME_CAPABILITY_ID.puzzleFeed),
  dailyPuzzle: defineCapability<DailyPuzzleFacet>(
    GAME_CAPABILITY_ID.dailyPuzzle
  ),
  history: defineCapability<HistoryFacet>(GAME_CAPABILITY_ID.history),
  study: defineCapability<StudyFacet>(GAME_CAPABILITY_ID.study),
  lesson: defineCapability<LessonFacet>(GAME_CAPABILITY_ID.lesson),
  settings: defineCapability<SettingsFacet>(GAME_CAPABILITY_ID.settings),
} as const;
