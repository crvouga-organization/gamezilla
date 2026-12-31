import type {
  Pause,
  PauseRecord,
  PullRequestSummary,
  PullRequests,
} from '../ports/operations';

export type ControlPorts = {
  readonly pause: Pause;
  readonly requests: PullRequests;
};
export type FactoryStatus = {
  readonly paused: boolean;
  readonly pauses: readonly PauseRecord[];
  readonly autoMerge: readonly PullRequestSummary[];
};
export type PauseOptions = {
  readonly reason: string;
  readonly disableAutoMerge: boolean;
  readonly except: readonly string[];
  readonly at: string;
};
export type PauseResult = {
  readonly pause: PauseRecord;
  readonly alreadyPaused: boolean;
  readonly disabled: readonly string[];
  readonly failed: readonly string[];
};
export type ResumeResult = {
  readonly lifted: readonly string[];
  readonly wasPaused: boolean;
};

async function autoMerge(
  requests: PullRequests
): Promise<readonly PullRequestSummary[]> {
  return (await requests.list()).filter((request) => request.autoMerge);
}

export async function readStatus(ports: ControlPorts): Promise<FactoryStatus> {
  const pauses = await ports.pause.records();
  return {
    paused: pauses.length > 0,
    pauses,
    autoMerge: await autoMerge(ports.requests),
  };
}

async function disableAll(ports: ControlPorts, except: readonly string[]) {
  const disabled: string[] = [];
  const failed: string[] = [];
  for (const { id } of await autoMerge(ports.requests)) {
    if (except.includes(id)) continue;
    try {
      await ports.requests.disableAutoMerge(id);
      disabled.push(id);
    } catch (error) {
      failed.push(`#${id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return { disabled, failed };
}

export async function pauseFactory(
  ports: ControlPorts,
  options: PauseOptions
): Promise<PauseResult> {
  const [existing] = await ports.pause.records();
  const pause =
    existing ?? (await ports.pause.place(options.reason, options.at));
  const alreadyPaused = existing !== undefined;
  if (!options.disableAutoMerge)
    return { pause, alreadyPaused, disabled: [], failed: [] };
  const { disabled, failed } = await disableAll(ports, options.except);
  if (disabled.length > 0)
    await ports.pause.note(
      pause.id,
      `Auto-merge disabled on ${disabled.map((id) => `#${id}`).join(', ')}. The merge queue merges them or enables auto-merge again after resume.`
    );
  return { pause, alreadyPaused, disabled, failed };
}

export async function resumeFactory(
  ports: ControlPorts,
  at: string
): Promise<ResumeResult> {
  const pauses = await ports.pause.records();
  const lifted: string[] = [];
  for (const { id } of pauses) {
    await ports.pause.lift(id, at);
    lifted.push(id);
  }
  return { lifted, wasPaused: pauses.length > 0 };
}

export function describeStatus(status: FactoryStatus): string {
  const lines = [
    status.paused
      ? `PAUSED by ${status.pauses.map(({ id, url }) => `#${id} ${url}`).join(', ')}`
      : 'RUNNING (not paused)',
  ];
  if (status.autoMerge.length === 0)
    lines.push('No open pull request has auto-merge enabled.');
  else
    lines.push(
      `${status.autoMerge.length} open pull request(s) with auto-merge enabled:`,
      ...status.autoMerge.map(({ id, title }) => `  #${id} ${title}`)
    );
  if (status.paused && status.autoMerge.length > 0)
    lines.push(
      'Pull requests with auto-merge enabled can still merge while paused: run `pause` again.'
    );
  return lines.join('\n');
}
