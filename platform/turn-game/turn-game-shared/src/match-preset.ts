export type GameConfiguration = {
  readonly apply: (
    position: string,
    choice: string,
    seed?: string
  ) => string | null;
  readonly restart: (position: string) => string;
};

export type MatchPreset = {
  readonly id: string;
  readonly name: string;
  readonly art?: { readonly lines: string; readonly accent: string };
  readonly position: string;
};
