import { expect, test } from 'bun:test';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { LIGHT_CYCLES_DUEL_HARNESS_GAME } from '@product/light-cycles-harness/light-cycles-harness-game';
import { PONG_HARNESS_GAME } from '@product/pong-harness/pong-harness-game';
import { QUORIDOR_HARNESS_GAME } from '@product/quoridor-harness/quoridor-harness-game';
import { closeSpaceScreen } from '@product/spaces-harness/space-actions';
import { returnToRetainedSpace } from '@product/spaces-harness/space-retained-actions';
import { stopOffered } from '@product/spaces-harness/space-stopping-ui-reads';
import {
  leaveOffered,
  readSpaceLink,
  renameOffered,
} from '@product/spaces-harness/spaces-ui-reads';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { openConformanceHarness } from './conformance-world';

// regression: simulation-board-release-reads-controls-while-disposed
test.each([
  { game: PONG_HARNESS_GAME, actor: 'alice' },
  { game: QUORIDOR_HARNESS_GAME, actor: 'bob' },
  { game: LIGHT_CYCLES_DUEL_HARNESS_GAME, actor: 'alice' },
])(
  '$actor minimizes and restores the same active $game.label game',
  async ({ game, actor }) => {
    await using s = await openConformanceHarness();
    await s.apply(establishGameSession, game.shared.id, {});
    await s.apply(focusActor, actor);
    expect(await s.read(leaveOffered, actor)).toBe(actor !== 'alice');
    expect(await s.read(renameOffered, actor)).toBe(actor === 'alice');
    expect(await s.read(stopOffered, actor)).toBe(actor === 'alice');
    const link = await s.read(readSpaceLink, actor);
    if (!link) throw new Error('Expected an open space');
    const before = await s.read((world) => gameSessionView(world, actor));
    expect(before.current?.status).toBe('active');
    await s.apply(closeSpaceScreen, actor);
    await s.apply(returnToRetainedSpace, actor, link);
    const seen = await s.read((world) => gameSessionView(world, actor));
    expect(seen.current?.id).toBe(before.current?.id);
    expect(seen.current?.status).toBe('active');
    expect(seen.current?.outcome ?? '').toBe('');
  },
  120_000
);
