import { assert } from '@platform/assert-shared/singleton';
import type { RoomState } from '@platform/room-shared/types';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { CONTENT_TRAILS } from '@product/game-puzzle-shared/content-trail-selection';
import type {
  GameDefinition,
  GameOwnRoom,
  SharedGameModule,
} from '@product/spaces-shared/game';

export type PuzzleOnlyGame = {
  readonly id: string;
  readonly puzzleContent: PuzzleContent;
  readonly own?: GameOwnRoom;
  readonly rules?: never;
};

export class DefinedPuzzleGame implements GameDefinition {
  readonly #defined = true;
  readonly id: string;
  readonly puzzleContent: PuzzleContent;
  readonly sharedModules: readonly SharedGameModule[] = [CONTENT_TRAILS];
  readonly commandRouters: GameOwnRoom['commandRouters'];
  readonly eventRouters: GameOwnRoom['eventRouters'];
  readonly recoverEffects = () => [];
  declare readonly initialState?: () => RoomState;
  declare readonly registration?: never;
  declare readonly turnGame?: never;
  declare readonly automation?: never;

  constructor(game: PuzzleOnlyGame) {
    assert.nonEmptyString(
      game.id,
      'DefinedPuzzleGame requires a non-empty game id'
    );
    assert.defined(
      game.puzzleContent,
      'DefinedPuzzleGame requires puzzle content'
    );
    this.id = game.id;
    this.puzzleContent = game.puzzleContent;
    this.commandRouters = game.own?.commandRouters ?? [];
    this.eventRouters = game.own?.eventRouters ?? [];
    if (game.own?.initialState !== undefined)
      this.initialState = game.own.initialState;
  }

  static made(value: unknown): value is DefinedPuzzleGame {
    return typeof value === 'object' && value !== null && #defined in value;
  }
}
