import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { DenialSurface } from './denial-surface';
import { unlockCopy } from './unlock-copy';

const TOPICS = [
  'space-private',
  'members-only',
  'host-only',
  'game-creator-only',
  'author-only',
  'attempt-owner',
  'friend-request',
  'space-invite',
  'profile-private',
  'billing-off',
  'subscribe-unavailable',
  'multiplayer.finish',
  'game-session.finish',
  'puzzle-management',
  'team-only',
] as const;

function RefusalWords(): JSX.Element {
  return (
    <Collection scope="topic" title="What a refused action says">
      <For each={TOPICS}>
        {(topic) => (
          <Entry
            behavior="read"
            title={unlockCopy(`unlock.${topic}.title`)}
            description={unlockCopy(`unlock.${topic}.body`)}
          />
        )}
      </For>
    </Collection>
  );
}

const meta = {
  id: 'components-permissions-refusal-words',
  title: 'Molecules/Permissions/Refusal words',
  component: DenialSurface,
  tags: ['autodocs'],
  parameters: { controls: { disable: true } },
  args: {
    decision: { allowed: false, reason: 'not_granted', policyVersion: 'story' },
  },
  render: () => <RefusalWords />,
} satisfies Meta<typeof DenialSurface>;
export default meta;

/** Every refusal says why and what to do next, and none reveals a block. */
export const Words: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('Not available')).toBeNull();
    await expect(canvas.getByText('Only the host can do this')).toBeVisible();
  },
};
