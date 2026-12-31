import { toast } from '@heroui/react';
import {
  autoMergeConfirmation,
  dequeueConfirmation,
  resumeConfirmation,
  startRunConfirmation,
  turnOffConfirmation,
  turnOnConfirmation,
} from '@platform/factory-console-shared/confirmations';
import {
  type ConsoleApi,
  errorText,
  Unauthorized,
} from '@platform/factory-console-shared/console-api';
import type { ConsoleHost } from '@platform/factory-console-shared/console-ports';
import type {
  PullRequest,
  WorkItem,
} from '@platform/factory-console-shared/overview';
import { clockTime } from '@platform/factory-console-shared/time-text';
import type {
  ActivityEntry,
  Confirmation,
} from '@platform/factory-console-shared/view-state';
import { useCallback, useRef, useState } from 'react';

const KEPT = 40;

type Request = Pick<Confirmation, 'action' | 'input' | 'confirmLabel' | 'done'>;

export type ConsoleActions = {
  readonly busy: boolean;
  readonly activity: readonly ActivityEntry[];
  readonly pending: Confirmation | undefined;
  readonly clearActivity: () => void;
  readonly cancel: () => void;
  readonly confirm: () => void;
  readonly startRun: () => void;
  readonly resume: () => void;
  readonly pause: (reason: string, disableAutoMerge: boolean) => void;
  readonly toggleAutoMerge: (request: PullRequest) => void;
  readonly addToQueue: (item: WorkItem) => void;
  readonly removeFromQueue: (item: WorkItem) => void;
  readonly setEnabled: (next: boolean) => void;
  readonly copy: (label: string, text: string) => void;
};

type Input = {
  readonly host: ConsoleHost;
  readonly api: ConsoleApi;
  readonly reload: () => Promise<unknown>;
  readonly onUnauthorized: () => void;
};

function useActivity(host: ConsoleHost) {
  const [activity, setActivity] = useState<readonly ActivityEntry[]>([]);
  const next = useRef(0);
  const record = useCallback(
    (label: string, detail: string, ok: boolean) => {
      next.current += 1;
      const entry: ActivityEntry = {
        id: next.current,
        at: clockTime(host.clock.now()),
        label,
        detail,
        ok,
      };
      setActivity((before) => [entry, ...before.slice(0, KEPT - 1)]);
    },
    [host]
  );
  return { activity, record, clearActivity: () => setActivity([]) };
}

function useRunner(
  input: Input,
  record: ReturnType<typeof useActivity>['record']
) {
  const { api, reload, onUnauthorized } = input;
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const run = useCallback(
    async (request: Request) => {
      if (locked.current) return;
      locked.current = true;
      setBusy(true);
      try {
        const reply = await api.act(request.action, request.input);
        const detail = reply.message ?? 'The factory accepted the request.';
        record(request.done, detail, true);
        toast.success(request.done, { description: detail });
        await reload();
      } catch (error) {
        if (error instanceof Unauthorized) onUnauthorized();
        const failed = `${request.confirmLabel} failed`;
        record(failed, errorText(error), false);
        toast.danger(failed, { description: errorText(error) });
      } finally {
        locked.current = false;
        setBusy(false);
      }
    },
    [api, onUnauthorized, record, reload]
  );
  return { busy, run };
}

function useCopy(host: ConsoleHost) {
  return useCallback(
    (label: string, text: string) => {
      void host.clipboard.copy(text).then(
        () => toast.success(`Copied ${label}`),
        () => toast.danger(`Could not copy ${label}`)
      );
    },
    [host]
  );
}

export function useActions(input: Input): ConsoleActions {
  const { activity, record, clearActivity } = useActivity(input.host);
  const { busy, run } = useRunner(input, record);
  const [pending, setPending] = useState<Confirmation | undefined>(undefined);
  const copy = useCopy(input.host);
  return {
    busy,
    activity,
    pending,
    clearActivity,
    copy,
    cancel: () => setPending(undefined),
    confirm: () => {
      setPending(undefined);
      if (pending) void run(pending);
    },
    startRun: () => setPending(startRunConfirmation()),
    resume: () => setPending(resumeConfirmation()),
    toggleAutoMerge: (request) => setPending(autoMergeConfirmation(request)),
    removeFromQueue: (item) => setPending(dequeueConfirmation(item)),
    setEnabled: (next) =>
      setPending(next ? turnOnConfirmation() : turnOffConfirmation()),
    pause: (reason, disableAutoMerge) =>
      void run({
        action: 'pause',
        input: { reason, disableAutoMerge },
        confirmLabel: 'Pause',
        done: 'Factory paused',
      }),
    addToQueue: (item) =>
      void run({
        action: 'queue-add',
        input: { id: item.id },
        confirmLabel: 'Add to queue',
        done: `#${item.id} added to the queue`,
      }),
  };
}
