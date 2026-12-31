export type GitHubLabels = {
  readonly ready: string;
  readonly triage: string;
  readonly paused: string;
  readonly held: string;
  readonly generated: string;
  readonly keepsOpen: string;
  readonly attempt: string;
  readonly blocked: readonly string[];
  readonly priority: readonly (readonly string[])[];
};

export type GitHubConfig = {
  readonly trunk: string;
  readonly branchPrefix: string;
  readonly labels: GitHubLabels;
  readonly workflows: Readonly<Record<string, string>>;
  readonly recoveryTitle: string | undefined;
  readonly enabledVariable: string;
  readonly shownVariables: readonly string[];
  readonly pauseNote: string;
};

const NAME = /^[\w./-]+$/;

export function checkedConfig(config: GitHubConfig): GitHubConfig {
  const { labels } = config;
  const names = [
    config.trunk,
    config.branchPrefix,
    config.enabledVariable,
    labels.ready,
    labels.triage,
    labels.paused,
    labels.held,
    labels.generated,
    labels.keepsOpen,
    labels.attempt,
    ...Object.values(config.workflows),
  ];
  const bad = names.find((name) => !NAME.test(name));
  if (bad !== undefined)
    throw new Error(`"${bad.slice(0, 40)}" is not a name GitHub accepts here`);
  return config;
}
