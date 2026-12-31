import { ArrowUpRightFromSquare, Magnifier } from '@gravity-ui/icons';
import { Button, CloseButton, InputGroup, Tooltip } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Segment } from '@heroui-pro/react/segment';
import { Widget } from '@heroui-pro/react/widget';
import {
  relativeTime,
  utcTime,
} from '@platform/factory-console-shared/time-text';
import type { ReactNode, SVGProps } from 'react';

export type IconType = (props: SVGProps<SVGSVGElement>) => ReactNode;

export function Panel({
  title,
  description,
  action,
  flush = false,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
  readonly flush?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Widget>
      <Widget.Header className="min-h-14 gap-4 py-2.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Widget.Title>{title}</Widget.Title>
          {description && (
            <Widget.Description>{description}</Widget.Description>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </Widget.Header>
      <Widget.Content className={flush ? 'p-0' : 'p-4'}>
        {children}
      </Widget.Content>
    </Widget>
  );
}

export function Empty({
  icon: Icon,
  title,
  description,
  action,
}: {
  readonly icon: IconType;
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="px-4 py-8">
      <EmptyState size="sm">
        <EmptyState.Header>
          <EmptyState.Media variant="icon">
            <Icon width={20} height={20} aria-hidden="true" />
          </EmptyState.Media>
          <EmptyState.Title>{title}</EmptyState.Title>
          <EmptyState.Description>{description}</EmptyState.Description>
        </EmptyState.Header>
        {action && <EmptyState.Content>{action}</EmptyState.Content>}
      </EmptyState>
    </div>
  );
}

export function ItemButton({
  id,
  title,
  detail,
  clamp = false,
  onPress,
}: {
  readonly id?: string;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly clamp?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="group flex w-full min-w-0 flex-col gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <span className="flex w-full min-w-0 items-baseline gap-2">
        {id && (
          <span className="shrink-0 font-mono text-xs text-muted tabular-nums">
            {id}
          </span>
        )}
        <span
          className={`min-w-0 text-sm font-medium leading-snug text-foreground transition-colors group-hover:text-accent ${clamp ? 'line-clamp-2' : 'truncate'}`}
        >
          {title}
        </span>
      </span>
      {detail && (
        <span className="flex w-full min-w-0 items-center gap-2 text-xs text-muted">
          {detail}
        </span>
      )}
    </button>
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
}) {
  return (
    <InputGroup fullWidth className="xl:max-w-sm">
      <InputGroup.Prefix>
        <Magnifier
          width={14}
          height={14}
          aria-hidden="true"
          className="text-muted"
        />
      </InputGroup.Prefix>
      <InputGroup.Input
        aria-label={label}
        placeholder={`${label}…`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <InputGroup.Suffix>
          <CloseButton aria-label="Clear search" onPress={() => onChange('')} />
        </InputGroup.Suffix>
      )}
    </InputGroup>
  );
}

export function Toolbar({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      {children}
    </div>
  );
}

export type Choice<T extends string> = {
  readonly id: T;
  readonly label: string;
  readonly count?: number;
};

export function Choices<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  readonly label: string;
  readonly value: T;
  readonly choices: readonly Choice<T>[];
  readonly onChange: (next: T) => void;
}) {
  const select = (key: string | number) => {
    const chosen = choices.find((choice) => choice.id === String(key));
    if (chosen) onChange(chosen.id);
  };
  return (
    <div className="max-w-full overflow-x-auto">
      <Segment
        aria-label={label}
        size="sm"
        selectedKey={value}
        onSelectionChange={select}
      >
        {choices.map((choice) => (
          <Segment.Item key={choice.id} id={choice.id}>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {choice.label}
              {choice.count !== undefined && (
                <span className="text-muted tabular-nums">{choice.count}</span>
              )}
            </span>
          </Segment.Item>
        ))}
      </Segment>
    </div>
  );
}

export function When({
  iso,
  now,
}: {
  readonly iso: string;
  readonly now: number;
}) {
  return (
    <Tooltip delay={300}>
      <Tooltip.Trigger>
        <span className="whitespace-nowrap text-xs text-muted tabular-nums">
          {relativeTime(iso, now)}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content>{utcTime(iso)}</Tooltip.Content>
    </Tooltip>
  );
}

export function OpenLink({
  href,
  label,
  text,
}: {
  readonly href: string;
  readonly label: string;
  readonly text?: string;
}) {
  return (
    <Tooltip delay={300}>
      <Tooltip.Trigger>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-muted transition-colors hover:bg-default hover:text-foreground"
        >
          {text}
          <ArrowUpRightFromSquare
            width={14}
            height={14}
            aria-hidden="true"
            className="shrink-0"
          />
        </a>
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

export function ActionButton({
  icon: Icon,
  label,
  tone = 'secondary',
  isDisabled = false,
  onPress,
}: {
  readonly icon: IconType;
  readonly label: string;
  readonly tone?: 'primary' | 'secondary' | 'ghost' | 'danger-soft' | 'danger';
  readonly isDisabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Button size="sm" variant={tone} isDisabled={isDisabled} onPress={onPress}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <Icon width={14} height={14} aria-hidden="true" className="shrink-0" />
        {label}
      </span>
    </Button>
  );
}
