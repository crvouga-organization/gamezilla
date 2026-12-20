import type { GameSide, GameWinner } from './game-rules';

export function gameClockTime(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  const minutes = String(Math.floor(ms / 60_000) % 60).padStart(2, '0');
  const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const millis = String(ms % 1000).padStart(3, '0');
  return `${hours}:${minutes}:${seconds}.${millis}`;
}

export type GameRecordMetadata = {
  readonly turnTimes?:
    | readonly ({
        readonly side: GameSide;
        readonly remainingMs: number;
        readonly spentMs: number;
      } | null)[]
    | undefined;
  readonly mode?: 'local' | 'bot' | 'space';
  readonly participants: readonly {
    readonly name: string;
    readonly rating: string | null;
  }[];
  readonly outcome: GameWinner;
  readonly reason: string | null;
  readonly timeControl: {
    readonly minutes: number;
    readonly incrementSeconds: number;
    readonly daysPerMove: number;
  } | null;
};
