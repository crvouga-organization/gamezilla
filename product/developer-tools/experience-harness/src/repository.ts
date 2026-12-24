export type WalkthroughRepository = {
  readonly root: string;
  readonly routeSources: () => readonly string[];
  readonly features: (file: string) => readonly string[] | undefined;
  readonly isReviewFile: (file: string) => boolean;
  readonly isHarnessFile: (file: string) => boolean;
};
