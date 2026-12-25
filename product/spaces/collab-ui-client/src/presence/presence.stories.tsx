import { EmptyState } from '@pkgs/ui-root-client-ts/empty-state';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { P } from '@pkgs/ui-root-client-ts/text';
import { Portrait } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Presence } from './index';

const clients = Array.from({ length: 8 }, (_, n) => ({
  id: `person-${n}`,
  clientId: `tab-${n}`,
}));
const avatar = () => <Portrait purpose="roster" subject="person" />;
export default {
  id: 'product-presence',
  title: 'Organisms/PresenceStrip',
  component: Presence,
  tags: ['autodocs'],
  parameters: { layout: 'padded', controls: { disable: true } },
} satisfies Meta;
export const Connected: StoryObj = {
  render: () => (
    <StackVertical gap="md">
      <Presence purpose="activity" clients={clients} portrait={avatar} />
      <Presence
        purpose="directory"
        rows={clients.map((client, n) => ({
          client,
          state: 'present' as const,
          title: `Player ${n + 1}`,
        }))}
        portrait={avatar}
      />
    </StackVertical>
  ),
};
export const Empty: StoryObj = {
  render: () => (
    <StackVertical gap="md">
      <Presence purpose="directory" rows={[]} portrait={avatar} />
      <EmptyState
        title="No one else here"
        body="Share the room link to invite another player."
      />
    </StackVertical>
  ),
};
export const Participant: StoryObj = {
  render: () => (
    <StackHorizontal gap="sm">
      <Presence
        purpose="contributor"
        members={clients.map((client) => client.id)}
        participant="person-0"
      />
      <P>Player 1</P>
    </StackHorizontal>
  ),
};
