import { expect } from '@playwright/test';
import {
  battleshipFleetsSeenBeyondShots,
  fireBattleshipShot,
} from '@product/app-shell-harness/battleship-journey';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import {
  createPongJourneyGuide,
  pongJourneyCourt,
  pongJourneyStart,
} from '@product/app-shell-harness/pong-journey-court';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { noMatchMove, seeMatchMove } from './board-moves';
import { find } from './games';
import { hosting } from './variants';

const board = 'multiplayer-board-';
export async function mover(d: Director) {
  const turns = async () =>
    Promise.all(
      d.players.map(async (p) =>
        (await p.loc('multiplayer-game').getAttribute('data-can-move')) ===
        'true'
          ? p.id
          : ''
      )
    );
  await expect
    .poll(async () => (await turns()).join(''), { timeout: 12000 })
    .toHaveLength(1);
  return d.actor((await turns()).join(''));
}
export async function turn(d: Director, n: number) {
  await d.together(d.all, (p) => seeMatchMove(p, n));
}
async function rack(d: Director) {
  await find(d, 'word-tiles');
  const first = await mover(d);
  await d.step(
    ['tiles', 'Racks', first.id],
    'Choose exchange instead of playing a word',
    'Only the active player can exchange tiles',
    async () => {
      await first.loc(board + 'more').press('Enter');
      await first.loc(board + 'exchange').press('Enter');
      await first.see(board + 'exchange-cancel');
      const second = d.players.find((p) => p !== first);
      await second?.absent(board + 'exchange-cancel');
      await expect(first.loc(board + 'exchange-confirm')).toBeDisabled();
    }
  );
  await d.step(
    ['choose', 'Racks', first.id],
    'Select a tile from the private rack',
    'The exchange becomes available',
    async () => {
      await first.page
        .locator('[data-testid^="multiplayer-board-rack-"]:visible')
        .first()
        .press('Enter');
      await first.verify('Exchange enabled', async () => {
        await expect(first.loc(board + 'exchange-confirm')).toBeEnabled();
        return 'Ready to exchange';
      });
    }
  );
  await d.step(
    ['exchange', 'Racks', first.id],
    'Trade the chosen tile',
    'The move is public and the turn changes',
    async () => {
      await first.loc(board + 'exchange-confirm').press('Enter');
      await turn(d, 1);
      expect((await mover(d)) === first).toBe(false);
    }
  );
  const second = await mover(d);
  await d.step(
    ['pass', 'Racks', second.id],
    'Pass the next turn',
    'Both move lists show the pass and the first player can act again',
    async () => {
      await second.loc(board + 'more').press('Enter');
      await second.loc(board + 'pass').press('Enter');
      await turn(d, 2);
      expect((await mover(d)).id).toBe(first.id);
    }
  );
}
async function race(d: Director) {
  await find(d, 'quoridor');
  const first = await mover(d);
  await d.step(
    ['pawn', 'Movement', first.id],
    'Move the south pawn forward',
    'The move is recorded on both boards',
    async () => {
      await first.hit(board + 'action-e2');
      await turn(d, 1);
    }
  );
  const second = await mover(d);
  await d.step(
    ['preview', 'Walls', second.id],
    'Preview a horizontal fence in front of the pawn',
    'The other player still sees the original board',
    async () => {
      const coordinates = second.loc(board + 'coordinates');
      if (await coordinates.isVisible()) await coordinates.press('Enter');
      await second.loc(board + 'mode-h').press('Enter');
      await second.loc(board + 'action-e2h').press('Enter');
      await second.see(board + 'wall-commit');
      await first.absent(board + 'wall-commit');
      await noMatchMove(first, 2);
    }
  );
  await d.step(
    ['commit', 'Walls', second.id],
    'Place the fence',
    'The fence is shared and the path straight ahead is blocked',
    async () => {
      await second.hit(board + 'wall-commit');
      await turn(d, 2);
      await first.verify('No legal move to e3', async () => {
        await expect(
          first
            .loc(board + 'action-e3')
            .and(first.page.locator(':enabled:not([aria-disabled=true])'))
        ).toBeHidden();
        return 'Blocked';
      });
    }
  );
  await d.step(
    ['detour', 'Movement', first.id],
    'Go around the new wall',
    'Both players see the turn to the west',
    async () => {
      await first.hit(board + 'action-d2');
      await d.together(d.all, (p) => seeMatchMove(p, 3, 'd2'));
    }
  );
}
async function privacy(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.together(d.all, async (p) => {
    const own = p.page.locator(
      '[data-testid^="multiplayer-board-own-"][aria-label*=": your "]'
    );
    await expect(own).toHaveCount(17, { timeout: 12000 });
    // A phone defers mounting the other grid until after the first paint.
    const target = p.page.locator(
      '[data-testid^="multiplayer-board-target-"][data-cell]'
    );
    await expect(target).toHaveCount(100, { timeout: 12000 });
  });
  const seen = await battleshipFleetsSeenBeyondShots({
    act: (_, read) => read(a.ui),
    actAsGuest: (_, read) => read(b.ui),
  });
  for (const [p, n] of [
    [a, seen.host],
    [b, seen.guest],
  ] as const)
    await p.verify('No unhit enemy ships exposed', async () => {
      expect(n).toBe(0);
      return 'Only own fleet and public shots';
    });
}
const press = (p: Player, name: string) =>
  p.page.getByRole('button', { name, exact: true }).click();
export async function fleets(d: Director, openingShots = true) {
  await find(d, 'battleship');
  await d.step(
    ['arrange', 'Fleets', d.all],
    'Choose a perimeter formation and mirror Basil’s fleet',
    'Each player has five ships and can confirm a private setup',
    () =>
      d.together(d.all, async (p) => {
        const choose = p.loc('multiplayer-setup-choose');
        await expect(choose).toBeDisabled();
        await press(p, 'More tools');
        await press(p, 'Perimeter fleet');
        if (p.id === 'B') await press(p, 'Mirror sideways');
        await p.verify('All ships placed', async () => {
          await expect(choose).toBeEnabled();
          return await p.loc('multiplayer-setup-progress').innerText();
        });
      })
  );
  await d.step(
    ['ready', 'Fleets', 'A'],
    'Confirm the first fleet',
    'The first captain waits while the other can still rearrange ships',
    async () => {
      const a = d.actor('A');
      await a.hit('multiplayer-setup-choose');
      await a.absent('multiplayer-setup-choose');
      const b = d.actor('B');
      await b.see('multiplayer-setup-choose');
      await expect(b.loc('multiplayer-setup-choose')).toBeEnabled();
    }
  );
  await d.step(
    ['private', 'Fleets', 'B'],
    'Lock in the other fleet',
    'Both captains see their own ships and no hidden enemy ships',
    async () => {
      const b = d.actor('B');
      await b.hit('multiplayer-setup-choose');
      await b.absent('multiplayer-setup-choose');
      await d.together(d.all, (p) => p.see('multiplayer-board'));
      await privacy(d);
    }
  );
  if (!openingShots) return;
  for (const [i, cell] of ['f2', 'a2'].entries()) {
    const p = await mover(d);
    await d.step(
      ['shot-' + (i + 1), 'First exchange', p.id],
      'Fire at ' + cell.toUpperCase(),
      'Both move lists update without revealing unhit ships',
      async () => {
        await fireBattleshipShot(p.ui, cell);
        await turn(d, i + 1);
        expect((await mover(d)).id).not.toBe(p.id);
        await privacy(d);
      }
    );
  }
}
const cardIds = (p: Player) =>
  hand(p).evaluateAll((list) =>
    list.map((node) => node.getAttribute('data-testid'))
  );
export const hand = (p: Player) =>
  p.page.locator('[data-testid^="multiplayer-board-card-"]:visible');
export async function deal(d: Director) {
  await find(d, 'hearts');
  await d.step(
    ['deal', 'Deal', d.all],
    'Check every hand',
    'The hands contain 52 distinct cards. Each player sees 13.',
    async () => {
      const cards = new Set<string>();
      await d.together(d.all, (p) =>
        p.verify('Thirteen unique cards', async () => {
          await expect(hand(p)).toHaveCount(13);
          const held = await cardIds(p);
          for (const card of held) {
            if (!card || cards.has(card))
              throw Error('Missing or repeated card');
            cards.add(card);
          }
          return '13 private cards';
        })
      );
      expect(cards.size).toBe(52);
    }
  );
}
async function hearts(d: Director) {
  await deal(d);
  const played = new Set<string>();
  for (let i = 1; i <= 4; i++) {
    const p = await mover(d);
    await d.step(
      ['card-' + i, 'First trick', p.id],
      p.meta.name + ' plays a legal card',
      'Exactly one card leaves this hand',
      async () => {
        if (played.has(p.id)) throw Error('Played twice in a trick');
        await hand(p)
          .and(p.page.locator('[aria-disabled=false]'))
          .first()
          .click();
        played.add(p.id);
        await d.together(d.all, (q) =>
          q.verify('Correct remaining hand size', async () => {
            const expected = played.has(q.id) ? 12 : 13;
            await expect(hand(q)).toHaveCount(expected);
            return expected + ' cards';
          })
        );
      }
    );
  }
  await d.step(
    ['trick', 'First trick', d.all],
    'Check who leads next',
    'Four hands have twelve cards and a single player can lead',
    async () => {
      const p = await mover(d);
      await p.see(board + 'center');
      await expect(
        hand(p).and(p.page.locator('[aria-disabled=false]')).first()
      ).toBeVisible();
    }
  );
}
async function finishedCourt(p: Player) {
  await p.verify('Court finished', async () => {
    await expect
      .poll(async () => (await pongJourneyCourt(p.ui)).stage)
      .toBe('finished');
    return 'Finished';
  });
}
async function rally(d: Director) {
  await find(d, 'pong');
  const a = d.actor('A'),
    b = d.actor('B');
  const first = await pongJourneyStart(a.ui);
  await d.together(d.all, (p) => p.loc('multiplayer-board').press('ArrowUp'));
  const side = first.side === 'white' ? 'left' : 'right';
  const lead = createPongJourneyGuide(first.court, first.side, first.side);
  const follow = createPongJourneyGuide(
    first.court,
    first.side === 'white' ? 'black' : 'white',
    first.side
  );
  await d.step(
    ['rally', 'Pong', d.all],
    'Play both paddles to the target score',
    'Both courts report a finished game',
    async () => {
      await expect
        .poll(
          async () => {
            if (await lead(a.ui)) return true;
            return follow(b.ui);
          },
          { timeout: 90000, intervals: [80] }
        )
        .toBe(true);
      await d.together(d.all, finishedCourt);
    }
  );
  await d.step(
    ['score', 'Pong', d.all],
    'Read the final score',
    'Both players see the same winner and score',
    async () => {
      const one = await pongJourneyCourt(a.ui),
        two = await pongJourneyCourt(b.ui);
      expect(two.winner).toBe(one.winner);
      expect(two.score).toEqual(one.score);
      if (!one.winner) throw Error('No Pong winner');
      expect(one.score[one.winner]).toBe(first.targetScore);
      await a.see(
        'multiplayer-announcement',
        one.winner === side ? 'You won' : 'You lost'
      );
      await b.see(
        'multiplayer-announcement',
        one.winner === side ? 'You lost' : 'You won'
      );
    }
  );
}
type Details = Pick<
  Plan['spec'],
  'id' | 'title' | 'description' | 'states' | 'sources'
>;
function match(game: string, perform: Plan['perform'], details: Details): Plan {
  return {
    spec: journey({
      ...details,
      routes: spaceRoutes,
      features: ['games', 'matchmaking', game],
      roles:
        game === 'hearts'
          ? ['First player', 'Second player', 'Third player', 'Fourth player']
          : ['Host', 'Opponent'],
    }),
    perform,
  };
}
export const arcade = [
  match('hearts', hearts, {
    id: 'trick',
    title: 'Four private hands',
    description:
      'Inspect the whole deal across four devices and play the first trick.',
    states: ['dealt', 'private hand', 'legal play', 'trick taken'],
    sources: [
      'hearts/hearts-hands',
      'hearts/hearts-tricks',
      'play/four-seat-matchmaking',
    ],
  }),
  match('battleship', fleets, {
    id: 'fleets',
    title: 'Opposing fleets',
    description:
      'Ready ships separately and fire two shots while checking the privacy of each fleet.',
    states: ['setup', 'waiting', 'hidden ships', 'fired'],
    sources: [
      'battleship/battleship-start',
      'battleship/battleship-hidden-fleets',
      'battleship/battleship-shots',
    ],
  }),
  match('quoridor', race, {
    id: 'walls',
    title: 'A wall across the path',
    description:
      'Preview a fence in private, commit it and route the other player around it.',
    states: ['advance', 'preview', 'blocked', 'detour'],
    sources: ['quoridor/quoridor-movement', 'quoridor/quoridor-walls'],
  }),
  match('word-tiles', rack, {
    id: 'racks',
    title: 'Exchange and pass',
    description: 'Trade a tile from a private rack and pass the next turn.',
    states: ['exchange', 'tile selected', 'traded', 'pass'],
    sources: ['word-tiles/word-tiles-racks', 'word-tiles/word-tiles-turns'],
  }),
  match('pong', rally, {
    id: 'rally',
    title: 'Play Pong to the final point',
    description:
      'Control both paddles in real time and compare the final scores.',
    states: ['live', 'scored', 'won', 'lost'],
    sources: ['pong/pong-shared-control', 'pong/pong-scoring'],
  }),
];
export async function ride(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const arena = 'game-session-board-arena';
  const rounds = a.loc('game-session-board-round');
  await d.step(
    ['quad', 'Light Cycles', 'A'],
    'Select four riders in the bot setup',
    'The host can start a four-seat arena',
    async () => {
      await openGameSetupInSpace(
        a.ui,
        'light-cycles-4',
        'vs-bot',
        'light-cycles'
      );
      await a.see('game-session-start');
    }
  );
  await d.step(
    ['race', 'Light Cycles', 'A'],
    'Start with three computer riders',
    'The arena tracks all four scores',
    async () => {
      await a.hit('game-session-start');
      await a.see(arena);
      await a.verify('Four scores', async () => {
        const rows = a.page.locator('[data-testid^=game-session-board-score-]');
        await expect(rows).toHaveCount(4);
        return (await rows.allTextContents()).join(' · ');
      });
    }
  );
  const before = await rounds.getAttribute('data-round');
  if (!before) throw Error('Race not started');
  await d.step(
    ['turn', 'Light Cycles', 'A'],
    'Steer with the keyboard and watch the round end',
    'The game advances to another round',
    async () => {
      await a.loc(arena).press('ArrowUp');
      await a.verify('A new round starts', async () => {
        await expect(rounds).not.toHaveAttribute('data-round', before, {
          timeout: 45000,
        });
        return await rounds.innerText();
      });
      await a.see(arena);
    }
  );
}
arcade.push({
  spec: journey({
    id: 'quad',
    title: 'Four riders on one screen',
    description:
      'Select a four-seat Light Cycles race, steer and follow the round change.',
    features: ['games', 'light-cycles'],
    roles: ['Rider'],
    states: ['mode selection', 'racing', 'next round'],
    routes: spaceRoutes,
    sources: [
      'light-cycles/light-cycles-bots-and-modes',
      'light-cycles/light-cycles-rounds',
      'light-cycles/light-cycles-riding',
    ],
  }),
  perform: ride,
});
