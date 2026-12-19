import { createSignal } from 'solid-js';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Avatar } from '../avatar/index';
import { CollectionScreen } from '../collection-screen/index';
import { EmptyState } from '../empty-state/index';
import { MenuRow } from '../menu-row/index';
import { TextInput } from '../text-input/index';
import { ScreenBodyVirtualList } from './index';
export default {
  id: 'templates-virtual-collection',
  title: 'Templates/ScreenBodyVirtualList',
  component: ScreenBodyVirtualList,
  tags: ['autodocs'],
  parameters: { appRouter: true, controls: { disable: true } },
} satisfies Meta<typeof ScreenBodyVirtualList>;
const players = Array.from({ length: 100 }, (_, n) => `Player ${n + 1}`);

function PlayerList(props: { players: string[] }) {
  const [query, setQuery] = createSignal('');
  const matches = () =>
    props.players.filter((name) =>
      name.toLowerCase().includes(query().trim().toLowerCase())
    );
  return (
    <CollectionScreen
      screenId="virtual-collection"
      breadcrumbs={[{ name: 'Players' }]}
      controls={
        <TextInput
          label="Find a player"
          value={query()}
          onChangeText={setQuery}
        />
      }
    >
      <ScreenBodyVirtualList
        items={matches()}
        keyExtractor={(item) => item}
        dataSet={{ testid: 'player-list' }}
        renderItem={(item) => (
          <MenuRow
            title={item}
            caption="Available to play"
            leading={
              <Avatar alt={item} tintKey={item} initials="P" size="md" />
            }
          />
        )}
        empty={
          props.players.length ? (
            <EmptyState
              title="No matches"
              body="Try another player name."
              action={{ label: 'Clear search', onClick: () => setQuery('') }}
            />
          ) : (
            <EmptyState
              title="No players yet"
              body="Players will appear here when they join this space."
            />
          )
        }
      />
    </CollectionScreen>
  );
}

export const Populated: StoryObj = {
  render: () => <PlayerList players={players} />,
};
export const Empty: StoryObj = {
  render: () => <PlayerList players={[]} />,
};

/** The last player remains reachable after the list recycles its first rows. */
export const EndOfList: StoryObj = {
  ...Populated,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = await canvas.findByTestId('player-list');
    list.scrollTop = list.scrollHeight;
    const last = await canvas.findByText('Player 100');
    last.scrollIntoView({ block: 'end' });
    await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      list.getBoundingClientRect().bottom + 1
    );
  },
};
