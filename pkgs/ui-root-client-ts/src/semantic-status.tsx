import type { JSX } from '@solidjs/web';
import {
  Badge,
  type BadgeIntent,
  type BadgeProps,
  type FixedBadgeProps,
  HostBadge,
} from './badge/index';

export { CurrentBadge, LiveBadge } from './badge/index';
export type StatusMeaning = BadgeIntent;

type StatusProps = Pick<BadgeProps, 'label' | 'dataSet' | 'icon'> & {
  meaning: StatusMeaning;
  subject?:
    | 'count'
    | 'participant'
    | 'identity'
    | 'entitlement'
    | 'progress'
    | 'fact'
    | 'result'
    | undefined;
  awaitingValue?: boolean | undefined;
  presence?: BadgeProps['dot'];
};

const treatment = {
  count: { size: 'sm', tone: 'solid' },
  participant: { size: 'sm', tone: 'subtle' },
  identity: { size: 'sm', tone: 'solid' },
  entitlement: { size: 'md', tone: 'solid' },
  progress: { size: 'md', tone: 'solid' },
  fact: { size: 'md', tone: 'subtle' },
  result: { size: 'sm', tone: 'solid' },
} as const satisfies Record<
  NonNullable<StatusProps['subject']>,
  Pick<BadgeProps, 'size' | 'tone'>
>;

export function Status(props: StatusProps): JSX.Element {
  const plan = () => treatment[props.subject ?? 'fact'];
  return (
    <Badge
      label={props.label}
      intent={props.meaning}
      size={plan().size}
      tone={plan().tone}
      icon={props.icon}
      invisible={props.awaitingValue}
      dot={props.presence}
      dataSet={props.dataSet}
    />
  );
}

export function HostStatus(props: FixedBadgeProps): JSX.Element {
  return <HostBadge size="sm" dataSet={props.dataSet} />;
}
