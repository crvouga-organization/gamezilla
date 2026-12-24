import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { readGameSessionIdentity } from '@product/game-session-harness/game-session-identity';
import { readGameSessionName } from '@product/game-session-harness/game-session-names';
import { readGameSessionInvitation } from '@product/game-session-harness/game-session-reads';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { openConformanceHarness } from '../../conformance-world';
import { forEveryGame } from '../game-suite';

forEveryGame(
  import.meta.path,
  (game) => {
    // regression: game-session-member-names-unsynced
    test('a guest invited from the link sees the host’s name on the invitation', async () => {
      await using s = await openConformanceHarness();
      await s.apply(startSpace, 'alice');
      const link = await s.read(readSpaceLink, 'alice');
      if (link === null) throw new Error('alice has no space link');
      await s.apply(joinViaLink, 'bob', link);
      await s.apply(openGameSessions, 'alice', game.shared.id);
      await s.apply(openGameSessions, 'bob', game.shared.id);
      await s.apply(configureGameSessionChoice, 'alice', {
        operation: 'create',
        mode: 'vs-human',
        game: game.shared.id,
      });
      const host = await s.read(readGameSessionName, 'alice', 'white');
      expect(host).toBeTruthy();
      await s.apply(configureGameSessionChoice, 'alice', {
        operation: 'invite',
        side: 'black',
        person: await s.read(readGameSessionIdentity, 'bob'),
      });
      const invitation = await s.until(
        (world) => readGameSessionInvitation(world, 'bob', 'black'),
        { pred: (text) => text !== null && text.includes(String(host)) }
      );
      expect(invitation).toContain(String(host));
    }, 120_000);
  },
  ['two seats']
);
