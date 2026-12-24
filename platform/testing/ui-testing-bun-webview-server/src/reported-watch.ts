export const PAGE_PROBLEMS_VARIABLE = 'HARNESS_PAGE_PROBLEMS';
export const ONLY_REPORTED = 'reported';

type PageWatch = {
  readonly problems: () => readonly string[];
  readonly settle: () => Promise<void>;
};

export function reportedWatch<Watch extends PageWatch>(
  watch: Watch,
  report: (problem: string) => void
): Watch {
  return {
    ...watch,
    problems: () => [],
    settle: async () => {
      await watch.settle();
      for (const problem of watch.problems()) report(problem);
    },
  };
}
