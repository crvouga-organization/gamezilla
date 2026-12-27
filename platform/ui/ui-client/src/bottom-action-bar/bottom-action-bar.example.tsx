import {
  BottomActionBar,
  type BottomActionBarProps,
} from '@platform/ui-client/bottom-action-bar';
import {
  ChevronRightIcon,
  LightbulbIcon,
  LogOutIcon,
  SettingsIcon,
  ShareIcon,
} from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import { ExampleRoot } from '../../storybook/fixtures/example-root';

const noop = (): void => undefined;

const ACTIONS_ONLY: BottomActionBarProps['items'] = [
  {
    type: 'action',
    id: 'hint',
    label: 'Hint',
    icon: LightbulbIcon,
    onClick: noop,
  },
  {
    type: 'action',
    id: 'retry',
    label: 'Retry',
    icon: LogOutIcon,
    onClick: noop,
  },
  {
    type: 'action',
    id: 'share',
    label: 'Share',
    icon: ShareIcon,
    onClick: noop,
  },
  {
    type: 'action',
    id: 'settings',
    label: 'Settings',
    icon: SettingsIcon,
    onClick: noop,
    selected: true,
  },
];

function mixedItems(): BottomActionBarProps['items'] {
  return [
    {
      type: 'action',
      id: 'hint',
      label: 'Hint',
      icon: LightbulbIcon,
      onClick: noop,
    },
    {
      type: 'action',
      id: 'retry',
      label: 'Retry',
      icon: LogOutIcon,
      onClick: noop,
    },
    {
      type: 'button',
      id: 'next',
      title: 'Next',
      endIcon: <ChevronRightIcon />,
      onClick: noop,
    },
  ];
}

const BUTTONS_ONLY: BottomActionBarProps['items'] = [
  {
    type: 'button',
    id: 'cancel',
    title: 'Cancel',
    intent: 'neutral',
    variant: 'outline',
    onClick: noop,
  },
  { type: 'button', id: 'confirm', title: 'Confirm', onClick: noop },
];

function SectionLabel(props: { label: string }): JSX.Element {
  return (
    <label class="text textLabel text-text-secondary">{props.label}</label>
  );
}

export default function BottomActionBarExample(): JSX.Element {
  const mixed = mixedItems();
  return (
    <ExampleRoot>
      <p class="text textCaption text-text-secondary">
        {
          'Chess.com-style play chrome. Mix labeled icon tabs with solid buttons.'
        }
      </p>
      <SectionLabel label="Actions only" />

      <BottomActionBar items={ACTIONS_ONLY} />

      <SectionLabel label="Mixed" />

      <BottomActionBar items={mixed} />

      <SectionLabel label="Buttons only" />

      <BottomActionBar items={BUTTONS_ONLY} />
    </ExampleRoot>
  );
}
