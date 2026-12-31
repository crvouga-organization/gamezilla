import type { PullRequest, WorkItem } from './overview';
import type { Confirmation } from './view-state';

export function startRunConfirmation(): Confirmation {
  return {
    title: 'Start a run now?',
    description:
      'Starts the factory pipeline now instead of waiting for the next scheduled run.',
    confirmLabel: 'Start run',
    tone: 'accent',
    action: 'dispatch',
    input: {},
    done: 'Run started',
  };
}

export function resumeConfirmation(): Confirmation {
  return {
    title: 'Resume the factory?',
    description:
      'Lifts every open pause. The next run takes work from the queue and merges again.',
    confirmLabel: 'Resume',
    tone: 'accent',
    action: 'resume',
    input: {},
    done: 'Factory resumed',
  };
}

export function autoMergeConfirmation(request: PullRequest): Confirmation {
  const on = request.autoMerge;
  return {
    title: `${on ? 'Disable' : 'Enable'} auto-merge on #${request.id}?`,
    description: on
      ? `"${request.title}" stays open until auto-merge is enabled again or someone merges it.`
      : `"${request.title}" merges by itself as soon as its required checks pass.`,
    confirmLabel: on ? 'Disable auto-merge' : 'Enable auto-merge',
    tone: on ? 'danger' : 'accent',
    action: on ? 'disable-auto-merge' : 'enable-auto-merge',
    input: { id: request.id },
    done: `Auto-merge ${on ? 'disabled' : 'enabled'} on #${request.id}`,
  };
}

export function dequeueConfirmation(item: WorkItem): Confirmation {
  return {
    title: `Remove #${item.id} from the queue?`,
    description:
      'The factory stops considering this work item. The item itself stays open.',
    confirmLabel: 'Remove from queue',
    tone: 'danger',
    action: 'queue-remove',
    input: { id: item.id },
    done: `#${item.id} removed from the queue`,
  };
}

export function turnOnConfirmation(): Confirmation {
  return {
    title: 'Turn the factory on?',
    description: 'Scheduled and manual runs take work and merge again.',
    confirmLabel: 'Turn on',
    tone: 'accent',
    action: 'enable',
    input: { enabled: true },
    done: 'Factory turned on',
  };
}

export function turnOffConfirmation(): Confirmation {
  return {
    title: 'Turn the factory off?',
    description:
      'Runs skip the work and merge steps until the factory is turned on again.',
    confirmLabel: 'Turn off',
    tone: 'danger',
    action: 'enable',
    input: { enabled: false },
    done: 'Factory turned off',
  };
}
