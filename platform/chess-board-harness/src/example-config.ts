import type { ChessBoardProps } from '@platform/chess-board-client/testing/evidence';

export type ExampleConfig = ChessBoardProps & {
  readonly motionCapabilities?: {
    readonly reducedMotion?: boolean;
    readonly lowEnd?: boolean;
    readonly webAnimations?: boolean;
  };
};
