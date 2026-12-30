import { useClock, useTimers } from '@platform/clock-client/solid';
import { dinosaurPreset } from '@platform/dinosaur-pet-client/catalog';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import { NEUTRAL_DINOSAUR } from '@product/permissions-shared/dinosaur';
import type { SpacePerson } from '@product/space-ui-client/visit';
import {
  DinosaurMoment,
  dinosaurMeetups,
  type Meetup,
} from '@product/spaces-device-shared/dinosaur-meetup';
import { type ComponentProps, For, onCleanup } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { DinosaurLobby } from './dinosaur-meetup';

const people: SpacePerson[] = [
  { id: 'ari', name: 'Ari', kind: 'person' },
  { id: 'bao', name: 'Bao', kind: 'person', dinosaur: dinosaurPreset('soft') },
  { id: 'cam', name: 'Cam', kind: 'person', dinosaur: dinosaurPreset('bold') },
];

const newcomers: SpacePerson[] = people.map((person) => ({
  ...person,
  dinosaur: {
    ...NEUTRAL_DINOSAUR,
    personality: person.id === 'ari' ? 'curious' : 'shy',
  },
}));

function renderLobbies({
  people: players,
  controls,
}: ComponentProps<typeof DinosaurLobby>) {
  const listeners = new Map<string, (event: Meetup) => void>();
  const relay = dinosaurMeetups({
    clock: useClock(),
    timers: useTimers(),
    broadcast: (payload, audience) => {
      if (!DinosaurMoment.is(payload)) return;
      for (const [id, listen] of listeners)
        if (!audience || audience.includes(id)) listen(payload.payload);
    },
  });
  onCleanup(relay.dispose);
  relay.presence(players.map((p) => ({ id: p.id, clientId: p.id })));
  function client(
    id: string
  ): ComponentProps<typeof DinosaurLobby>['connection'] {
    return {
      send: (message) => relay.handle(id, message),
      listen: (receive) => {
        listeners.set(id, receive);
        return () => {
          listeners.delete(id);
        };
      },
    };
  }
  return (
    <For each={players}>
      {(p) => {
        const connection = client(p.id);
        return (
          <Section purpose="preference" testId={p.id}>
            <DinosaurLobby
              controls={controls}
              connection={connection}
              people={players.map((other) => ({
                ...other,
                you: other.id === p.id,
              }))}
            />
          </Section>
        );
      }}
    </For>
  );
}
const meta = {
  id: 'screens-space-dinosaurs',
  title: 'Screens/Space/Dinosaurs',
  component: DinosaurLobby,
  args: { people, controls: true, connection: null },
  parameters: { controls: { exclude: ['connection'] } },
  render: renderLobbies,
} satisfies Meta<typeof DinosaurLobby>;
export default meta;
type Story = StoryObj<typeof meta>;
export const AtRest: Story = {};
export const Together: Story = {
  play: async ({ canvasElement }) => {
    const clients = within(canvasElement);
    const ari = within(clients.getByTestId('ari'));
    const bao = within(clients.getByTestId('bao'));
    const cam = within(clients.getByTestId('cam'));
    await userEvent.click(ari.getByTestId('pet-ask-dance'));
    await expect(cam.queryByTestId('pet-accept')).toBeNull();
    await userEvent.click(await bao.findByTestId('pet-accept'));
    for (const viewer of [ari, bao, cam]) {
      await expect(viewer.getByTestId('space-dinosaur-pair')).toHaveAttribute(
        'data-activity',
        'dance'
      );
    }
  },
};

export const Newcomer: Story = {
  args: { people: newcomers },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const all = () => page.getAllByTestId('space-dinosaur-pair');
    advanceStoryTime(canvasElement, 3000);
    await expect(all()).toHaveLength(3);
    for (const pair of all()) {
      await expect(pair).toHaveAttribute('data-encounter', 'ambient');
      await expect(pair).toHaveAttribute('data-first', 'curious');
      await expect(pair).toHaveAttribute('data-second', 'shy');
    }
    await expect(page.queryByTestId('pet-accept')).toBeNull();
  },
};
