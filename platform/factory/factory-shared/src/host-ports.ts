export type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export type Report = (message: string) => void;

export type Spawn = (
  name: string,
  args: readonly string[],
  input?: string
) => { status: number | null; stdout: string; stderr: string };
