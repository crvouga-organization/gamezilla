import { Kbd } from '@heroui/react';
import { Command } from '@heroui-pro/react/command';
import {
  Activity,
  Columns3,
  GitPullRequest,
  Inbox,
  LayoutDashboard,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Tag,
} from 'lucide-react';
import type { Issue, Overview, Pull } from '../api';
import { isArmed } from '../board';
import type { InspectableItem, PageId } from '../types';

function CommandActionsGroup({
  paused,
  select,
  onDispatch,
  onPause,
  onResume,
  onRefresh,
}: {
  readonly paused: boolean;
  readonly select: (fn: () => void) => void;
  readonly onDispatch: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onRefresh: () => void;
}) {
  return (
    <Command.Group heading="Actions">
      <Command.Item
        id="act-dispatch"
        textValue="Run factory sweep now dispatch"
        onAction={() => select(onDispatch)}
      >
        <Play size={15} className="text-accent" />
        <span>Run factory sweep now</span>
      </Command.Item>
      {paused ? (
        <Command.Item
          id="act-resume"
          textValue="Resume software factory"
          onAction={() => select(onResume)}
        >
          <RotateCcw size={15} className="text-success" />
          <span>Resume software factory</span>
        </Command.Item>
      ) : (
        <Command.Item
          id="act-pause"
          textValue="Pause software factory stop"
          onAction={() => select(onPause)}
        >
          <Pause size={15} className="text-danger" />
          <span>Pause software factory…</span>
        </Command.Item>
      )}
      <Command.Item
        id="act-refresh"
        textValue="Refresh live factory data reload"
        onAction={() => select(onRefresh)}
      >
        <RefreshCw size={15} className="text-muted" />
        <span>Refresh live data</span>
      </Command.Item>
    </Command.Group>
  );
}

function CommandNavigationGroup({
  select,
  onNavigate,
}: {
  readonly select: (fn: () => void) => void;
  readonly onNavigate: (page: PageId) => void;
}) {
  return (
    <Command.Group heading="Navigation">
      <Command.Item
        id="nav-overview"
        textValue="Overview dashboard home status"
        onAction={() => select(() => onNavigate('overview'))}
      >
        <LayoutDashboard size={15} className="text-muted" />
        <span>Overview</span>
      </Command.Item>
      <Command.Item
        id="nav-pipeline"
        textValue="Pipeline kanban board stages"
        onAction={() => select(() => onNavigate('pipeline'))}
      >
        <Columns3 size={15} className="text-muted" />
        <span>Pipeline Board</span>
      </Command.Item>
      <Command.Item
        id="nav-merge-lane"
        textValue="Merge Lane pull requests auto-merge"
        onAction={() => select(() => onNavigate('merge-lane'))}
      >
        <GitPullRequest size={15} className="text-muted" />
        <span>Merge Lane</span>
      </Command.Item>
      <Command.Item
        id="nav-issues"
        textValue="Issues queue triage agent-ready"
        onAction={() => select(() => onNavigate('issues'))}
      >
        <Inbox size={15} className="text-muted" />
        <span>Issues (Queue &amp; Triage)</span>
      </Command.Item>
      <Command.Item
        id="nav-runs"
        textValue="Workflow Runs GitHub Actions sweeps"
        onAction={() => select(() => onNavigate('runs'))}
      >
        <Activity size={15} className="text-muted" />
        <span>Workflow Runs</span>
      </Command.Item>
      <Command.Item
        id="nav-settings"
        textValue="Settings master switch inference variables"
        onAction={() => select(() => onNavigate('settings'))}
      >
        <Settings size={15} className="text-muted" />
        <span>Settings</span>
      </Command.Item>
    </Command.Group>
  );
}

function CommandEntitiesGroups({
  pulls,
  queue,
  triage,
  select,
  onInspect,
}: {
  readonly pulls: readonly Pull[];
  readonly queue: readonly Issue[];
  readonly triage: readonly Issue[];
  readonly select: (fn: () => void) => void;
  readonly onInspect: (item: InspectableItem) => void;
}) {
  return (
    <>
      {pulls.length > 0 && (
        <>
          <Command.Separator />
          <Command.Group heading="Open Pull Requests">
            {pulls.map((pull) => (
              <Command.Item
                key={pull.number}
                id={`pr-${pull.number}`}
                textValue={`#${pull.number} ${pull.title} ${pull.headRefName}`}
                onAction={() =>
                  select(() => onInspect({ kind: 'pull', item: pull }))
                }
              >
                <GitPullRequest
                  size={15}
                  className={
                    isArmed(pull)
                      ? 'text-success shrink-0'
                      : 'text-muted shrink-0'
                  }
                />
                <span className="font-mono text-xs text-muted shrink-0 tabular-nums">
                  #{pull.number}
                </span>
                <span className="truncate">{pull.title}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </>
      )}

      {(queue.length > 0 || triage.length > 0) && (
        <>
          <Command.Separator />
          <Command.Group heading="Issues">
            {queue.map((issue) => (
              <Command.Item
                key={`q-${issue.number}`}
                id={`issue-q-${issue.number}`}
                textValue={`#${issue.number} ${issue.title} queue agent-ready`}
                onAction={() =>
                  select(() =>
                    onInspect({ kind: 'issue', lane: 'queue', item: issue })
                  )
                }
              >
                <Inbox size={15} className="text-accent shrink-0" />
                <span className="font-mono text-xs text-muted shrink-0 tabular-nums">
                  #{issue.number}
                </span>
                <span className="truncate">{issue.title}</span>
              </Command.Item>
            ))}
            {triage.map((issue) => (
              <Command.Item
                key={`t-${issue.number}`}
                id={`issue-t-${issue.number}`}
                textValue={`#${issue.number} ${issue.title} triage`}
                onAction={() =>
                  select(() =>
                    onInspect({ kind: 'issue', lane: 'triage', item: issue })
                  )
                }
              >
                <Tag size={15} className="text-muted shrink-0" />
                <span className="font-mono text-xs text-muted shrink-0 tabular-nums">
                  #{issue.number}
                </span>
                <span className="truncate">{issue.title}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </>
      )}
    </>
  );
}

export function CommandPalette({
  isOpen,
  data,
  onClose,
  onNavigate,
  onInspect,
  onDispatch,
  onPause,
  onResume,
  onRefresh,
}: {
  readonly isOpen: boolean;
  readonly data: Overview | undefined;
  readonly onClose: () => void;
  readonly onNavigate: (page: PageId) => void;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onDispatch: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onRefresh: () => void;
}) {
  const select = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <Command>
      <Command.Backdrop
        isOpen={isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Command.Container size="md">
          <Command.Dialog>
            <Command.Header>
              <Command.InputGroup>
                <Command.InputGroup.Prefix>
                  <Search size={16} className="text-muted" />
                </Command.InputGroup.Prefix>
                <Command.InputGroup.Input placeholder="Jump to view, PR, issue, or action…" />
                <Command.InputGroup.ClearButton />
              </Command.InputGroup>
            </Command.Header>

            <Command.List
              renderEmptyState={() => (
                <div className="py-10 text-center text-sm text-muted">
                  No matching views, items, or commands.
                </div>
              )}
            >
              <CommandActionsGroup
                paused={Boolean(data?.status?.paused)}
                select={select}
                onDispatch={onDispatch}
                onPause={onPause}
                onResume={onResume}
                onRefresh={onRefresh}
              />
              <Command.Separator />
              <CommandNavigationGroup select={select} onNavigate={onNavigate} />
              <CommandEntitiesGroups
                pulls={(data?.pulls ?? []).slice(0, 12)}
                queue={(data?.queue ?? []).slice(0, 8)}
                triage={(data?.triage ?? []).slice(0, 6)}
                select={select}
                onInspect={onInspect}
              />
            </Command.List>

            <Command.Footer className="flex items-center justify-between text-xs text-muted">
              <span>Navigate with ↑ ↓ · Select with ↵</span>
              <span className="flex items-center gap-1.5">
                <Kbd>
                  <Kbd.Content>Esc</Kbd.Content>
                </Kbd>
                to close
              </span>
            </Command.Footer>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}
