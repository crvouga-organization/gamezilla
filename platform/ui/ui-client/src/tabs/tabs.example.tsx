import { StackVertical } from '@platform/ui-client/stack';
import type { TabItem } from '@platform/ui-client/tabs';
import { Tabs } from '@platform/ui-client/tabs';
import { P } from '@platform/ui-client/text';
import { cssPx } from '@platform/ui-shared/css-px';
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

export function RightToLeftTabs(): JSX.Element {
  return (
    <ExampleRoot>
      <div dir="rtl" class="box" style={{ 'max-width': cssPx(240) }}>
        <Tabs
          aria-label="Sections"
          defaultValue="stats"
          items={[
            { value: 'activity', label: 'Activity' },
            { value: 'badges', label: 'Badges' },
            { value: 'friends', label: 'Friends' },
            { value: 'matches', label: 'Matches' },
            { value: 'stats', label: 'Stats' },
          ]}
        />
      </div>
    </ExampleRoot>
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
