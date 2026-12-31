import { toast } from '@heroui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AuthRequiredError,
  act,
  clearStoredToken,
  fetchOverview,
  type Issue,
  type Overview,
  type Pull,
  setStoredToken,
} from './api';
import { isArmed } from './board';
import type {
  ConfirmRequest,
  PageId,
  RefreshIntervalMs,
  SessionActionEntry,
} from './types';

const VALID_PAGES = new Set<PageId>([
  'overview',
  'pipeline',
  'merge-lane',
  'issues',
  'runs',
  'settings',
]);

function readPageFromHash(): PageId {
  const raw = window.location.hash.replace(/^#/, '') as PageId;
  return VALID_PAGES.has(raw) ? raw : 'overview';
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useHashNavigation() {
  const [page, setPage] = useState<PageId>(readPageFromHash);

  const navigate = useCallback((next: PageId) => {
    setPage(next);
    if (window.location.hash !== `#${next}`) {
      window.history.replaceState(null, '', `#${next}`);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setPage(readPageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return { page, navigate };
}

export function useFactoryData(refreshMs: RefreshIntervalMs) {
  const [data, setData] = useState<Overview | undefined>();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const mounted = useRef(true);

  const handleLoadFailure = useCallback((error: unknown, manual: boolean) => {
    if (error instanceof AuthRequiredError) {
      setAuthError(error.message);
      setAuthOpen(true);
      setLoadError(error.message);
      return;
    }
    const message = errorMessageOf(error);
    setLoadError(message);
    if (manual) toast.danger('Refresh failed', { description: message });
  }, []);

  const refresh = useCallback(
    async (manual = false) => {
      setRefreshing(true);
      try {
        const next = await fetchOverview();
        if (!mounted.current) return;
        setData(next);
        setLoadError(null);
        setAuthError(null);
        if (manual) toast.info('Factory state refreshed');
      } catch (error) {
        if (mounted.current) handleLoadFailure(error, manual);
      } finally {
        if (mounted.current) setRefreshing(false);
      }
    },
    [handleLoadFailure]
  );

  useEffect(() => {
    mounted.current = true;
    void refresh(false);
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (refreshMs === 0) return;
    const id = window.setInterval(() => void refresh(false), refreshMs);
    return () => window.clearInterval(id);
  }, [refreshMs, refresh]);

  const submitToken = useCallback(
    (token: string) => {
      setStoredToken(token);
      setAuthOpen(false);
      setAuthError(null);
      void refresh(true);
    },
    [refresh]
  );

  const clearToken = useCallback(() => {
    clearStoredToken();
    toast.info('Console token cleared');
    void refresh(false);
  }, [refresh]);

  return {
    data,
    loadError,
    refreshing,
    authOpen,
    authError,
    setAuthOpen,
    setAuthError,
    refresh,
    submitToken,
    clearToken,
  };
}

type ExecuteFn = (
  endpoint: string,
  body: Record<string, unknown>,
  label: string,
  fallback: string
) => Promise<void>;

function buildDispatchConfirm(execute: ExecuteFn): ConfirmRequest {
  return {
    title: 'Run factory sweep now?',
    description:
      'Dispatches factory.yml on main immediately, ahead of the next scheduled 5-minute clock tick.',
    confirmLabel: 'Run sweep',
    tone: 'accent',
    onConfirm: () =>
      void execute(
        'dispatch',
        {},
        'Sweep dispatched',
        'Software Factory workflow dispatched on main.'
      ),
  };
}

function buildResumeConfirm(execute: ExecuteFn): ConfirmRequest {
  return {
    title: 'Resume the software factory?',
    description:
      'Closes open factory-paused issue(s). The next sweep resumes claiming issues and running the merge lane.',
    confirmLabel: 'Resume factory',
    tone: 'accent',
    onConfirm: () =>
      void execute(
        'resume',
        {},
        'Factory resumed',
        'Pause issue closed and automation resumed.'
      ),
  };
}

function buildArmConfirm(pull: Pull, execute: ExecuteFn): ConfirmRequest {
  const armed = isArmed(pull);
  return {
    title: armed
      ? `Disarm auto-merge on #${pull.number}?`
      : `Arm auto-merge on #${pull.number}?`,
    description: armed
      ? `"${pull.title}" will stay open until auto-merge is enabled again or merged manually.`
      : `"${pull.title}" will squash-merge automatically as soon as required checks pass.`,
    confirmLabel: armed ? 'Disarm auto-merge' : 'Arm auto-merge',
    tone: armed ? 'danger' : 'accent',
    onConfirm: () =>
      void execute(
        armed ? 'disable-auto-merge' : 'enable-auto-merge',
        { id: pull.id ?? String(pull.number) },
        armed ? `Disarmed #${pull.number}` : `Armed #${pull.number}`,
        armed
          ? `Auto-merge disabled on PR #${pull.number}.`
          : `Auto-merge armed on PR #${pull.number}.`
      ),
  };
}

function buildRemoveConfirm(issue: Issue, execute: ExecuteFn): ConfirmRequest {
  return {
    title: `Remove #${issue.number} from queue?`,
    description:
      'Removes the agent-ready label from this issue. Other labels stay intact and the issue remains open.',
    confirmLabel: 'Remove from queue',
    tone: 'danger',
    onConfirm: () =>
      void execute(
        'queue-remove',
        { id: issue.id ?? String(issue.number) },
        `Dequeued #${issue.number}`,
        `Removed agent-ready label from issue #${issue.number}.`
      ),
  };
}

function buildEnableConfirm(next: boolean, execute: ExecuteFn): ConfirmRequest {
  return {
    title: next ? 'Enable FACTORY_ENABLED?' : 'Disable FACTORY_ENABLED?',
    description: next
      ? 'Sets FACTORY_ENABLED=true so scheduled and manual sweeps run worker and merge jobs.'
      : 'Sets FACTORY_ENABLED=false. Worker and merge jobs will be skipped until re-enabled.',
    confirmLabel: next ? 'Enable factory' : 'Disable factory',
    tone: next ? 'accent' : 'danger',
    onConfirm: () =>
      void execute(
        'enable',
        { enabled: next },
        next ? 'FACTORY_ENABLED = true' : 'FACTORY_ENABLED = false',
        next
          ? 'Master automation switch enabled.'
          : 'Master automation switch disabled.'
      ),
  };
}

export function useFactoryActions({
  refresh,
  onAuthError,
  onConfirmRequest,
}: {
  readonly refresh: (manual?: boolean) => Promise<void>;
  readonly onAuthError: (message: string) => void;
  readonly onConfirmRequest: (request: ConfirmRequest) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [sessionLog, setSessionLog] = useState<SessionActionEntry[]>([]);

  const appendSession = useCallback(
    (label: string, detail: string, ok: boolean) => {
      const entry: SessionActionEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString().slice(11, 19),
        label,
        detail,
        ok,
      };
      setSessionLog((prev) => [entry, ...prev.slice(0, 39)]);
    },
    []
  );

  const execute: ExecuteFn = useCallback(
    async (endpoint, body, label, fallback) => {
      if (busy) return;
      setBusy(true);
      try {
        const out = await act(endpoint, body);
        const detail = typeof out.message === 'string' ? out.message : fallback;
        appendSession(label, detail, true);
        toast.success(label, { description: detail });
        await refresh(false);
      } catch (error) {
        if (error instanceof AuthRequiredError) onAuthError(error.message);
        const message = errorMessageOf(error);
        appendSession(label, message, false);
        toast.danger(`${label} failed`, { description: message });
      } finally {
        setBusy(false);
      }
    },
    [appendSession, busy, onAuthError, refresh]
  );

  return {
    busy,
    sessionLog,
    clearSessionLog: () => setSessionLog([]),
    requestDispatch: () => onConfirmRequest(buildDispatchConfirm(execute)),
    requestResume: () => onConfirmRequest(buildResumeConfirm(execute)),
    pauseFactory: (reason: string, disarm: boolean) =>
      void execute(
        'pause',
        { reason, disableAutoMerge: disarm },
        'Factory paused',
        disarm
          ? `Paused (${reason}) and disarmed armed PRs.`
          : `Paused (${reason}).`
      ),
    toggleArm: (pull: Pull) => onConfirmRequest(buildArmConfirm(pull, execute)),
    promoteIssue: (issue: Issue) =>
      void execute(
        'queue-add',
        { id: issue.id ?? String(issue.number) },
        `Promoted #${issue.number}`,
        `Issue #${issue.number} marked agent-ready.`
      ),
    removeIssue: (issue: Issue) =>
      onConfirmRequest(buildRemoveConfirm(issue, execute)),
    toggleEnabled: (next: boolean) =>
      onConfirmRequest(buildEnableConfirm(next, execute)),
  };
}
