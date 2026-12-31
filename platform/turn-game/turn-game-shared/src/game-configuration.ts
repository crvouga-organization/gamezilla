export type GameConfiguration = {
  readonly apply: (
    position: string,
    choice: string,
    seed?: string
  ) => string | null;
  readonly restart: (position: string) => string;
};
