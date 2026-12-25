import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { TabItem } from '@pkgs/ui-root-client-ts/tabs';
import { Tabs } from '@pkgs/ui-root-client-ts/tabs';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import {
  ExampleSection,
  ExampleTile,
} from '../../storybook/fixtures/example-section';

type ProfileTab = 'games' | 'friends' | 'saved';

const ITEMS: readonly TabItem<ProfileTab>[] = [
  { value: 'games', label: 'Games', badge: 12 },
  { value: 'friends', label: 'Friends', badge: 3 },
  { value: 'saved', label: 'Saved' },
];

const WITH_DISABLED: readonly TabItem[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week', disabled: true },
  { value: 'month', label: 'Month' },
];

function Panel(props: { value: string }): JSX.Element {
  return (
    <StackVertical paddingY="md">
      <ExampleTile label={`${props.value} panel`} />
    </StackVertical>
  );
}

function Controlled(): JSX.Element {
  const [tab, setTab] = createSignal<ProfileTab>('friends');
  return (
    <StackVertical gap="sm">
      <Tabs
        aria-label="Profile, controlled"
        items={ITEMS}
        value={tab()}
        onValueChange={setTab}
      >
        {(value) => <Panel value={value} />}
      </Tabs>
      <P variant="caption">{`Selected: ${tab()}`}</P>
    </StackVertical>
  );
}

export default function TabsExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Counts: equal width on compact, leading edge on wide">
        <Tabs aria-label="Profile" items={ITEMS}>
          {(value) => <Panel value={value} />}
        </Tabs>
      </ExampleSection>
      <ExampleSection title="A disabled tab">
        <Tabs aria-label="Range" items={WITH_DISABLED}>
          {(value) => <Panel value={value} />}
        </Tabs>
      </ExampleSection>
      <ExampleSection title="A default value">
        <Tabs
          aria-label="Range, from month"
          items={WITH_DISABLED}
          defaultValue="month"
        >
          {(value) => <Panel value={value} />}
        </Tabs>
      </ExampleSection>
      <ExampleSection title="Controlled">
        <Controlled />
      </ExampleSection>
    </ExampleRoot>
  );
}
