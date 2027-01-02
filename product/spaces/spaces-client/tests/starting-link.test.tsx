import { afterEach, expect, test } from 'bun:test';
import { Observation } from '@platform/ui-evidence-client/testing';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useStartingLink } from '@product/spaces-client/starting-link';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import {
  GAME_ID,
  mountSpaceGames,
  readyGame,
  SPACE_ID,
} from './space-games-menu';

afterEach(cleanup);

const HOST_ID = '22222222-2222-4222-8222-222222222222';

function SaysWhatStarts(): JSX.Element {
  const link = useStartingLink(
    useSpaceCan(SPACE_ID, PERMISSION.spacesShowScreen)
  );
  return <Observation testId="starting">{JSON.stringify(link())}</Observation>;
}

const game: GameClientDefinition = {
  ...readyGame(),
  MainMenu: () => <SaysWhatStarts />,
};

async function starting(options: { search: string; openedBy?: string }) {
  await mountSpaceGames({ online: true, game, ...options });
  return (await screen.findByTestId('starting')).textContent;
}

test('the host’s link starts its game', async () => {
  expect(await starting({ search: `?game=${GAME_ID}&play=computer` })).toBe(
    JSON.stringify({ game: GAME_ID, kind: 'computer' })
  );
});

test('a link to a game alone starts nothing', async () => {
  expect(await starting({ search: `?game=${GAME_ID}` })).toBe('null');
});

// A guest's link stays in the address, so waiting for it would never end.
test('a guest who may not change the screen waits for nothing', async () => {
  expect(
    await starting({
      search: `?game=${GAME_ID}&play=computer`,
      openedBy: HOST_ID,
    })
  ).toBe('null');
});
