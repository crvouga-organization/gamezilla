import { Chip } from '@heroui/react';
import type { FactoryHealth } from '@platform/factory-console-shared/health';
import type {
  PullRequest,
  Run,
} from '@platform/factory-console-shared/overview';
import { type RunState, runState } from '@platform/factory-console-shared/runs';
import {
  Bot,
  CircleCheck,
  CircleDot,
  CircleMinus,
  CirclePause,
  CircleX,
  Clock,
  GitMerge,
  LoaderCircle,
  type LucideIcon,
  PowerOff,
  User,
} from 'lucide-react';
import type { ReactNode } from 'react';

export type Tone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export function Tag({
  tone = 'default',
  variant = 'soft',
  icon: Icon,
  spin = false,
  children,
}: {
  readonly tone?: Tone;
  readonly variant?: 'soft' | 'secondary';
  readonly icon?: LucideIcon;
  readonly spin?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Chip size="sm" variant={variant} color={tone} className="shrink-0">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
        {Icon && (
          <Icon
            size={12}
            aria-hidden="true"
            className={spin ? 'shrink-0 animate-spin' : 'shrink-0'}
          />
        )}
        {children}
      </span>
    </Chip>
  );
}

type Look = {
  readonly label: string;
  readonly tone: Tone;
  readonly icon: LucideIcon;
  readonly spin?: boolean;
};

const HEALTH: Readonly<Record<FactoryHealth, Look>> = {
  loading: {
    label: 'Connecting',
    tone: 'default',
    icon: LoaderCircle,
    spin: true,
  },
  paused: { label: 'Paused', tone: 'danger', icon: CirclePause },
  off: { label: 'Off', tone: 'warning', icon: PowerOff },
  running: { label: 'Running', tone: 'accent', icon: LoaderCircle, spin: true },
  idle: { label: 'Ready', tone: 'success', icon: CircleCheck },
};

const RUN: Readonly<Record<RunState, Look>> = {
  waiting: { label: 'Queued', tone: 'warning', icon: Clock },
  running: { label: 'Running', tone: 'accent', icon: LoaderCircle, spin: true },
  passed: { label: 'Passed', tone: 'success', icon: CircleCheck },
  failed: { label: 'Failed', tone: 'danger', icon: CircleX },
  other: { label: 'Skipped', tone: 'default', icon: CircleMinus },
};

const PRIORITY: Readonly<Record<string, Tone>> = {
  P0: 'danger',
  P1: 'warning',
  P2: 'accent',
};

export const HEALTH_TONE: Readonly<Record<FactoryHealth, Tone>> = {
  loading: 'default',
  paused: 'danger',
  off: 'warning',
  running: 'accent',
  idle: 'success',
};

function LookTag({
  look,
  label,
}: {
  readonly look: Look;
  readonly label?: string;
}) {
  return (
    <Tag tone={look.tone} icon={look.icon} spin={look.spin === true}>
      {label ?? look.label}
    </Tag>
  );
}

export function HealthChip({ health }: { readonly health: FactoryHealth }) {
  return <LookTag look={HEALTH[health]} />;
}

export function RunChip({ run }: { readonly run: Run }) {
  const look = RUN[runState(run)];
  return run.outcome === 'cancelled' ? (
    <LookTag look={look} label="Cancelled" />
  ) : (
    <LookTag look={look} />
  );
}

export function AutoMergeChip({ request }: { readonly request: PullRequest }) {
  return request.autoMerge ? (
    <Tag tone="success" icon={GitMerge}>
      Auto-merge on
    </Tag>
  ) : (
    <Tag tone="default" icon={CircleDot}>
      Auto-merge off
    </Tag>
  );
}

export function AuthorChip({ request }: { readonly request: PullRequest }) {
  return request.author === 'factory' ? (
    <Tag tone="accent" icon={Bot}>
      Factory
    </Tag>
  ) : (
    <Tag variant="secondary" icon={User}>
      Person
    </Tag>
  );
}

export function PriorityChip({ priority }: { readonly priority: string }) {
  return <Tag tone={PRIORITY[priority] ?? 'default'}>{priority}</Tag>;
}
