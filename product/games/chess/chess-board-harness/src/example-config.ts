import type { ChessBoardProps } from '@pkgs/chess-board-root-client-ts/testing/evidence';

export type ExampleConfig = ChessBoardProps & {
  readonly motionCapabilities?: {
    readonly reducedMotion?: boolean;
    readonly lowEnd?: boolean;
    readonly webAnimations?: boolean;
  };
};
