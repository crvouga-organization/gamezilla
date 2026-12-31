import { Button, Chip, Drawer, Separator, toast } from '@heroui/react';
import {
  ArrowUpRight,
  Clock,
  Copy,
  GitBranch,
  GitPullRequest,
  Inbox,
  Lock,
  LockOpen,
  Tag,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useRef } from 'react';
import type { Issue, Pull, Run } from '../api';
import {
  extractIssueMeta,
  formatDuration,
  formatRelativeTime,
  formatUtcTimestamp,
  isArmed,
  isRunActive,
  parseRunTitle,
} from '../board';
import type { InspectableItem } from '../types';
import {
  AutoMergeChip,
  PriorityChip,
  PullOriginChip,
  RunStatusChip,
} from './status-badges';

function copyText(value: string, label: string) {
  navigator.clipboard?.writeText(value).then(
    () => toast.success(`Copied ${label}`),
    () => toast.danger(`Could not copy ${label}`)
  );
}

function MetaRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <span className="shrink-0 text-xs font-medium text-muted">{label}</span>
      <span className="min-w-0 text-right text-foreground">{value}</span>
    </div>
  );
}

function IssueInspector({
  issue,
  lane,
  busy,
  onPromote,
  onRemove,
  onClose,
}: {
  readonly issue: Issue;
  readonly lane: 'queue' | 'triage';
  readonly busy: boolean;
  readonly onPromote: (issue: Issue) => void;
  readonly onRemove: (issue: Issue) => void;
  readonly onClose: () => void;
}) {
  const meta = extractIssueMeta(issue);
  return (
    <>
      <Drawer.Header className="border-b border-separator pb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <Chip
            size="sm"
            variant="soft"
            color={lane === 'queue' ? 'accent' : 'default'}
          >
            {lane === 'queue' ? <Inbox size={11} /> : <Tag size={11} />}
            {lane === 'queue' ? 'Agent-Ready Queue' : 'Needs Triage'}
          </Chip>
          {meta.priority && <PriorityChip priority={meta.priority} />}
          <span className="font-mono text-xs text-muted tabular-nums">
            #{issue.number}
          </span>
        </div>
        <Drawer.Heading className="text-base font-semibold leading-snug text-foreground break-words">
          {issue.title}
        </Drawer.Heading>
      </Drawer.Header>

      <Drawer.Body className="space-y-5 py-5">
        <div className="rounded-xl border border-separator bg-surface px-4 divide-y divide-separator">
          <MetaRow
            label="Issue Number"
            value={
              <span className="font-mono tabular-nums">#{issue.number}</span>
            }
          />
          <MetaRow
            label="Opened"
            value={
              <span className="tabular-nums">
                {formatRelativeTime(issue.createdAt)}{' '}
                <span className="text-xs text-muted">
                  ({formatUtcTimestamp(issue.createdAt)})
                </span>
              </span>
            }
          />
          {meta.domain && <MetaRow label="Domain" value={meta.domain} />}
          {meta.source && <MetaRow label="Source" value={meta.source} />}
          {meta.finding && <MetaRow label="Finding" value={meta.finding} />}
        </div>

        {meta.labels.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted">
              Labels ({meta.labels.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {meta.labels.map((label) => (
                <Chip key={label} size="sm" variant="secondary" color="default">
                  {label}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </Drawer.Body>

      <Drawer.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-4">
        <a
          href={issue.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          Open on GitHub
          <ArrowUpRight size={14} />
        </a>
        {lane === 'triage' ? (
          <Button
            size="sm"
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              onClose();
              onPromote(issue);
            }}
          >
            <Tag size={14} />
            Mark agent-ready
          </Button>
        ) : (
          <Button
            size="sm"
            variant="danger-soft"
            isDisabled={busy}
            onPress={() => {
              onClose();
              onRemove(issue);
            }}
          >
            <Trash2 size={14} />
            Remove from queue
          </Button>
        )}
      </Drawer.Footer>
    </>
  );
}

function PullInspector({
  pull,
  busy,
  onToggleArm,
  onClose,
}: {
  readonly pull: Pull;
  readonly busy: boolean;
  readonly onToggleArm: (pull: Pull) => void;
  readonly onClose: () => void;
}) {
  const armed = isArmed(pull);
  const amr = pull.autoMergeRequest;
  return (
    <>
      <Drawer.Header className="border-b border-separator pb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <AutoMergeChip pull={pull} />
          <PullOriginChip pull={pull} />
          <span className="font-mono text-xs text-muted tabular-nums">
            #{pull.number}
          </span>
        </div>
        <Drawer.Heading className="text-base font-semibold leading-snug text-foreground break-words">
          {pull.title}
        </Drawer.Heading>
      </Drawer.Header>

      <Drawer.Body className="space-y-5 py-5">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-separator bg-surface px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch size={14} className="shrink-0 text-muted" />
            <span className="truncate font-mono text-xs text-foreground">
              {pull.headRefName}
            </span>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Copy branch name"
            onPress={() => copyText(pull.headRefName, 'branch name')}
          >
            <Copy size={13} />
          </Button>
        </div>

        <div className="rounded-xl border border-separator bg-surface px-4 divide-y divide-separator">
          <MetaRow
            label="Pull Request"
            value={
              <span className="font-mono tabular-nums">#{pull.number}</span>
            }
          />
          <MetaRow
            label="Created"
            value={
              <span className="tabular-nums">
                {formatRelativeTime(pull.createdAt)}{' '}
                <span className="text-xs text-muted">
                  ({formatUtcTimestamp(pull.createdAt)})
                </span>
              </span>
            }
          />
          <MetaRow label="Auto-merge" value={armed ? 'Enabled' : 'Disabled'} />
          {amr?.mergeMethod && (
            <MetaRow
              label="Merge Method"
              value={
                <span className="font-mono text-xs">{amr.mergeMethod}</span>
              }
            />
          )}
          {amr?.enabledBy?.login && (
            <MetaRow
              label="Armed By"
              value={amr.enabledBy.name || `@${amr.enabledBy.login}`}
            />
          )}
          {amr?.enabledAt && (
            <MetaRow
              label="Armed At"
              value={
                <span className="tabular-nums">
                  {formatUtcTimestamp(amr.enabledAt)}
                </span>
              }
            />
          )}
        </div>

        {amr?.commitBody && (
          <div className="space-y-2">
            <Separator />
            <div className="text-xs font-medium text-muted">
              Squash Commit Summary
            </div>
            <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-separator bg-surface p-3.5 text-xs leading-relaxed text-muted">
              {amr.commitBody}
            </div>
          </div>
        )}
      </Drawer.Body>

      <Drawer.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-4">
        <a
          href={pull.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          Open PR on GitHub
          <ArrowUpRight size={14} />
        </a>
        <Button
          size="sm"
          variant={armed ? 'danger-soft' : 'primary'}
          isDisabled={busy}
          onPress={() => {
            onClose();
            onToggleArm(pull);
          }}
        >
          {armed ? <LockOpen size={14} /> : <Lock size={14} />}
          {armed ? 'Disarm auto-merge' : 'Arm auto-merge'}
        </Button>
      </Drawer.Footer>
    </>
  );
}

function RunInspector({ run }: { readonly run: Run }) {
  const parsed = parseRunTitle(run.displayTitle);
  const active = isRunActive(run);
  return (
    <>
      <Drawer.Header className="border-b border-separator pb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <RunStatusChip run={run} />
          <Chip size="sm" variant="secondary" color="default">
            <Terminal size={11} />
            {run.event}
          </Chip>
        </div>
        <Drawer.Heading className="text-base font-semibold leading-snug text-foreground break-words">
          {parsed.workflow}
        </Drawer.Heading>
        {parsed.subject && (
          <p className="text-sm text-muted">{parsed.subject}</p>
        )}
      </Drawer.Header>

      <Drawer.Body className="py-5">
        <div className="rounded-xl border border-separator bg-surface px-4 divide-y divide-separator">
          <MetaRow
            label="Run ID"
            value={
              <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums">
                {run.databaseId}
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  className="size-6 min-w-6"
                  aria-label="Copy run ID"
                  onPress={() => copyText(String(run.databaseId), 'run ID')}
                >
                  <Copy size={12} />
                </Button>
              </span>
            }
          />
          <MetaRow label="Status" value={run.status} />
          <MetaRow label="Conclusion" value={run.conclusion || 'Pending'} />
          <MetaRow
            label="Duration"
            value={
              <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums">
                <Clock size={12} className="text-muted" />
                {formatDuration(
                  run.createdAt,
                  run.updatedAt,
                  Date.now(),
                  active
                )}
              </span>
            }
          />
          <MetaRow
            label="Started"
            value={
              <span className="tabular-nums">
                {formatUtcTimestamp(run.createdAt)}
              </span>
            }
          />
          <MetaRow
            label="Last Updated"
            value={
              <span className="tabular-nums">
                {formatUtcTimestamp(run.updatedAt)}
              </span>
            }
          />
        </div>
      </Drawer.Body>

      <Drawer.Footer className="flex items-center justify-between gap-2 border-t border-separator pt-4">
        <span className="text-xs text-muted flex items-center gap-1.5">
          <GitPullRequest size={13} />
          GitHub Actions
        </span>
        <a
          href={run.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          View workflow logs
          <ArrowUpRight size={14} />
        </a>
      </Drawer.Footer>
    </>
  );
}

export function DetailDrawer({
  item,
  busy,
  onClose,
  onToggleArm,
  onPromoteIssue,
  onRemoveIssue,
}: {
  readonly item: InspectableItem | null;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onToggleArm: (pull: Pull) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
}) {
  const lastItemRef = useRef<InspectableItem | null>(null);
  if (item !== null) lastItemRef.current = item;
  const active = item ?? lastItemRef.current;

  return (
    <Drawer>
      <Drawer.Backdrop
        isOpen={item !== null}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Drawer.Content placement="right">
          <Drawer.Dialog className="w-[440px] max-w-[92vw] border-l border-separator">
            <Drawer.CloseTrigger />
            {active?.kind === 'issue' && (
              <IssueInspector
                issue={active.item}
                lane={active.lane}
                busy={busy}
                onPromote={onPromoteIssue}
                onRemove={onRemoveIssue}
                onClose={onClose}
              />
            )}
            {active?.kind === 'pull' && (
              <PullInspector
                pull={active.item}
                busy={busy}
                onToggleArm={onToggleArm}
                onClose={onClose}
              />
            )}
            {active?.kind === 'run' && <RunInspector run={active.item} />}
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
