import { Chip } from '@heroui/react';
import {
  CircleCheck,
  CircleMinus,
  CirclePause,
  CircleX,
  Clock,
  Cpu,
  LoaderCircle,
  Lock,
  LockOpen,
  PowerOff,
  User,
} from 'lucide-react';
import type { Pull, Run } from '../api';
import {
  classifyRun,
  type FactoryHealth,
  isArmed,
  isFactoryPull,
} from '../board';

export function FactoryStateChip({
  health,
}: {
  readonly health: FactoryHealth;
}) {
  if (health === 'loading') {
    return (
      <Chip size="sm" variant="soft" color="default">
        <LoaderCircle size={12} className="animate-spin" />
        Connecting
      </Chip>
    );
  }
  if (health === 'paused') {
    return (
      <Chip size="sm" variant="soft" color="danger">
        <CirclePause size={12} />
        Paused
      </Chip>
    );
  }
  if (health === 'disabled') {
    return (
      <Chip size="sm" variant="soft" color="warning">
        <PowerOff size={12} />
        Disabled
      </Chip>
    );
  }
  if (health === 'active') {
    return (
      <Chip size="sm" variant="soft" color="accent">
        <LoaderCircle size={12} className="animate-spin" />
        Sweep active
      </Chip>
    );
  }
  return (
    <Chip size="sm" variant="soft" color="success">
      <span className="size-1.5 rounded-full bg-success" />
      Operational
    </Chip>
  );
}

export function RunStatusChip({ run }: { readonly run: Run }) {
  const bucket = classifyRun(run);
  if (bucket === 'running') {
    return (
      <Chip size="sm" variant="soft" color="accent">
        <LoaderCircle size={12} className="animate-spin" />
        Running
      </Chip>
    );
  }
  if (bucket === 'waiting') {
    const label =
      run.status === 'waiting'
        ? 'Waiting'
        : run.status === 'pending'
          ? 'Pending'
          : 'Queued';
    return (
      <Chip size="sm" variant="soft" color="warning">
        <Clock size={12} />
        {label}
      </Chip>
    );
  }
  if (bucket === 'success') {
    return (
      <Chip size="sm" variant="soft" color="success">
        <CircleCheck size={12} />
        Passed
      </Chip>
    );
  }
  if (bucket === 'failed') {
    const label =
      run.conclusion === 'cancelled'
        ? 'Cancelled'
        : run.conclusion === 'timed_out'
          ? 'Timed out'
          : 'Failed';
    return (
      <Chip size="sm" variant="soft" color="danger">
        <CircleX size={12} />
        {label}
      </Chip>
    );
  }
  return (
    <Chip size="sm" variant="soft" color="default">
      <CircleMinus size={12} />
      {run.conclusion || run.status || 'Skipped'}
    </Chip>
  );
}

export function AutoMergeChip({ pull }: { readonly pull: Pull }) {
  const armed = isArmed(pull);
  return armed ? (
    <Chip size="sm" variant="soft" color="success">
      <Lock size={11} />
      Armed
    </Chip>
  ) : (
    <Chip size="sm" variant="soft" color="default">
      <LockOpen size={11} />
      Unarmed
    </Chip>
  );
}

export function PullOriginChip({ pull }: { readonly pull: Pull }) {
  const fromFactory = isFactoryPull(pull);
  return fromFactory ? (
    <Chip size="sm" variant="soft" color="accent">
      <Cpu size={11} />
      Factory
    </Chip>
  ) : (
    <Chip size="sm" variant="secondary" color="default">
      <User size={11} />
      Human
    </Chip>
  );
}

export function PriorityChip({ priority }: { readonly priority: string }) {
  const color =
    priority === 'P0'
      ? 'danger'
      : priority === 'P1'
        ? 'warning'
        : priority === 'P2'
          ? 'accent'
          : 'default';
  return (
    <Chip size="sm" variant="soft" color={color}>
      {priority}
    </Chip>
  );
}
