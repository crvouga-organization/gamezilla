import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { journey, spaceRoutes } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import { deal, fleets, hand, mover, turn } from './actions/arcade';
import { find } from './actions/games';
import { hosting } from './actions/variants';

const board = 'multiplayer-board-';
const outcome = 'multiplayer-announcement';

async function decision(d: Director, winner: Player) {
  await d.step(
    ['result', 'Result', d.all],
    'Check the result on both boards',
    'Only the winning player sees a victory',
    () =>
      d.together(d.all, async (p) => {
        await p.see(outcome, p.id === winner.id ? 'You won' : 'You lost');
        await p.attribute('multiplayer-game', 'data-can-move', 'false');
      })
  );
}
async function race(d: Director) {
  await find(d, 'quoridor');
  const south = await mover(d);
  const route = [
    'e2',
    'e8',
    'e3',
    'e7',
    'e4',
    'e6',
    'e5',
    'e4',
    'e6',
    'e3',
    'e7',
    'e2',
    'e8',
    'e1',
  ];
  for (const [i, square] of route.entries()) {
    const next = await mover(d);
    await d.step(
      [
        `advance-${i + 1}`,
        i === 7 ? 'Jump' : i > 7 ? 'Finish' : 'Advance',
        next.id,
      ],
      i === 7
        ? 'Jump over the opposing pawn to e4'
        : 'Move to ' + square + ' with Enter',
      `Both players see move ${i + 1}` + ' to ' + square,
      async () => {
        expect(next.id === south.id).toBe(i % 2 === 0);
        await next.loc(board + 'action-' + square).press('Enter');
        await d.together(d.all, (p) =>
          p.see(`multiplayer-move-${i + 1}`, square)
        );
      }
    );
  }
  const north = d.players.find((p) => p.id !== south.id);
  if (!north) throw Error('Missing north player');
  await decision(d, north);
}
async function passes(d: Director) {
  await find(d, 'word-tiles');
  for (let i = 1; i <= 6; i++) {
    const actor = await mover(d);
    await d.step(
      [`pass-${i}`, 'Scoreless turns', actor.id],
      `Pass turn ${i}`,
      i === 6
        ? 'Six successive passes end play on both boards'
        : 'The pass is recorded for both players',
      async () => {
        await actor.loc(board + 'more').press('Enter');
        await actor.loc(board + 'pass').press('Enter');
        await turn(d, i);
        if (i === 6)
          await d.together(d.all, async (p) => {
            await p.attribute('multiplayer-game', 'data-can-move', 'false');
            await p.verify('Final result', async () => {
              const result = p.loc(outcome);
              await expect(result).toHaveText(/won|lost|draw|tied/i, {
                timeout: 15000,
              });
              return result.innerText();
            });
          });
      }
    );
  }
}
const candidates =
  'at to it in on or is of as an be by me my am go so us he we do up no if oh ah ma pa hi ha ax ox qi za ex aw ay aa ad ae ai al ar ba bi bo da de ed ef eh el em en er es et fa gi gu hm ho id jo ka ki la li lo mi mm mo mu na ne nu od oe oi om op os ow oy pe pi re sh si ta te ti uh um un ut wo xi xu ya ye yo'.split(
    ' '
  );
async function letters(p: Player) {
  const tiles = p.page.locator('[data-rack-tile]:visible');
  await expect(tiles).toHaveCount(7);
  const available = await tiles.evaluateAll((els) =>
    els.map((el) => ({
      key: el.getAttribute('data-testid') ?? '',
      letter: el.textContent?.trim().charAt(0).toLowerCase(),
    }))
  );
  for (const word of candidates) {
    const one = available.find((t) => t.letter === word[0]);
    const two = available.find(
      (t) => t.letter === word[1] && t.key !== one?.key
    );
    if (one && two) return { one: one.key, two: two.key, word };
  }
  return null;
}
async function tradeRack(d: Director, p: Player, i: number) {
  await d.step(
    [`trade-${i}`, 'Rack', p.id],
    'Exchange a rack without a short opening',
    'The rack changes and the turn passes',
    async () => {
      await p.hit(board + 'more', board + 'exchange');
      for (const item of await p.page.locator('[data-rack-tile]:visible').all())
        await item.press('Enter');
      await p.hit(board + 'exchange-confirm');
      await turn(d, i + 1);
    }
  );
}
async function word(d: Director) {
  await find(d, 'word-tiles');
  for (let i = 0; i < 5; i++) {
    const p = await mover(d);
    const available = await letters(p);
    if (!available) {
      await tradeRack(d, p, i);
      continue;
    }
    await d.step(
      ['draft', 'Word', p.id],
      'Place ' + available.word.toUpperCase() + ' across the centre',
      'The centre square is tentative and only the active player can submit',
      async () => {
        for (const [key, cell] of [
          [available.one, 'h8'],
          [available.two, 'i8'],
        ] as const) {
          await p.loc(key).press('Enter');
          await p.loc(board + 'cell-' + cell).press('Enter');
        }
        await p.attribute(board + 'cell-h8', 'data-state', 'tentative');
        await p.see(board + 'status');
        await expect(p.loc(board + 'submit')).toBeEnabled();
      }
    );
    await d.step(
      ['play', 'Word', p.id],
      'Submit the opening word',
      'Both devices see the same played letters and record the turn',
      async () => {
        await p.loc(board + 'submit').press('Enter');
        await turn(d, i + 1);
        await d.together(d.all, async (q) => {
          for (const [j, cell] of ['h8', 'i8'].entries())
            await q.verify('Shared letter on ' + cell, async () => {
              const letter = available.word.charAt(j);
              const target = q.loc(board + 'cell-' + cell);
              await expect(target).toHaveAttribute(
                'data-letter',
                new RegExp(letter, 'i')
              );
              return letter;
            });
        });
      }
    );
    return;
  }
  throw Error('No supported two-letter opening was dealt');
}
async function sinking(d: Director) {
  await fleets(d, false);
  const targets = new Map<string, string[]>();
  for (const p of d.players) {
    const occupied = await p.page
      .locator('[data-testid^="multiplayer-board-own-"][aria-label*=": your "]')
      .evaluateAll((nodes) =>
        nodes.map(
          (el) => el.getAttribute('data-testid')?.split('-').at(-1) ?? ''
        )
      );
    expect(occupied).toHaveLength(17);
    targets.set(p.id, occupied);
  }
  const first = await mover(d);
  for (let i = 1; i <= 33; i++) {
    const p = await mover(d);
    const target = d.players.find((actor) => actor !== p);
    const cell = target && targets.get(target.id)?.shift();
    if (!cell) throw Error('No target left');
    await d.step(
      [`hit-${i}`, 'Fleet battle', p.id],
      'Fire on the agreed formation at ' + cell.toUpperCase(),
      'Both shot histories update and the target reports damage',
      async () => {
        const button = p.loc(board + 'target-' + cell);
        await button.press('Enter');
        if (await p.loc(board + 'patterns').isVisible())
          await button.press('Enter');
        await turn(d, i);
        await p.verify('Visible damage', async () => {
          await expect(button).toHaveAttribute('aria-label', /hit|sunk/i);
          return (await button.getAttribute('aria-label')) ?? cell;
        });
      }
    );
  }
  await decision(d, first);
}
async function hearts(d: Director) {
  await deal(d);
  for (let i = 0; i < 13; i++) {
    const played = new Set<string>();
    await d.step(
      [`trick-${i + 1}`, 'Deal', d.all],
      `Play trick ${i + 1}` + ' using legal cards',
      'Four different players contribute one card each',
      async () => {
        for (let n = 0; n < 4; n++) {
          const p = await mover(d);
          if (played.has(p.id))
            throw Error('Unexpected second play in one trick');
          const legal = hand(p)
            .and(p.page.locator('[aria-disabled=false]'))
            .first();
          await p.verify('Play one legal card', async () => {
            await expect(legal).toBeVisible();
            const name = await legal.getAttribute('aria-label');
            await legal.press('Enter');
            if (i < 12) await expect(hand(p)).toHaveCount(12 - i);
            else
              await expect(p.loc('multiplayer-game')).toHaveAttribute(
                'data-can-move',
                'false'
              );
            return name ?? 'Card played';
          });
          played.add(p.id);
        }
      }
    );
  }
  await d.step(
    ['new-deal', 'Score', d.all],
    'Inspect the following deal',
    'Each participant receives a fresh hand of thirteen cards',
    () =>
      new Promise<void>((resolve) => {
        resolve(
          d.together(d.all, (p) =>
            p.verify('New hand', async () => {
              await expect(hand(p)).toHaveCount(13, { timeout: 20000 });
              return '13 cards';
            })
          )
        );
      })
  );
}
function ending(
  details: Pick<
    Plan['spec'],
    'id' | 'title' | 'description' | 'sources' | 'states'
  >,
  perform: Plan['perform']
): Plan {
  return {
    spec: journey({
      ...details,
      features: [
        'games',
        'matchmaking',
        details.sources[0]?.split('/')[0] ?? 'games',
      ],
      routes: spaceRoutes,
      roles:
        perform === hearts
          ? ['Player one', 'Player two', 'Player three', 'Player four']
          : ['Player one', 'Player two'],
    }),
    perform,
  };
}
export const endings = [
  ending(
    {
      id: 'goal-row',
      title: 'Over the pawn to the goal',
      description:
        'Play Classic Quoridor by keyboard until the north pawn reaches the opposite row.',
      states: ['opposed pawns', 'jump', 'victory', 'loss'],
      sources: [
        'quoridor/quoridor-objectives',
        'quoridor/quoridor-health',
        'quoridor/quoridor-accessibility',
        'quoridor/quoridor-modes',
      ],
    },
    race
  ),
  ending(
    {
      id: 'six-passes',
      title: 'Six scoreless turns',
      description: 'Pass on alternate devices until the Word Tiles game ends.',
      states: ['pass', 'completed'],
      sources: ['word-tiles/word-tiles-endings'],
    },
    passes
  ),
  ending(
    {
      id: 'centre-word',
      title: 'The opening word',
      description:
        'Build a short word using visible rack letters, inspect its score and play it across the centre.',
      states: ['rack', 'tentative', 'shared word'],
      sources: ['word-tiles/word-tiles-words', 'word-tiles/word-tiles-scores'],
    },
    word
  ),
  ending(
    {
      id: 'sink-fleet',
      title: 'Sink the opposing fleet',
      description:
        'Agree to target the occupied coordinates of both perimeter presets in order and inspect the final hit.',
      states: ['positioned', 'hit', 'sunk', 'won'],
      sources: [
        'battleship/battleship-sinking',
        'battleship/battleship-health',
        'battleship/battleship-accessibility',
      ],
    },
    sinking
  ),
  ending(
    {
      id: 'deal-score',
      title: 'A full Hearts deal',
      description:
        'Play thirteen tricks using the keyboard and inspect the next deal across all four hands.',
      states: ['dealt', 'tricks', 'new deal'],
      sources: [
        'hearts/hearts-accessibility',
        'hearts/hearts-breaking',
        'hearts/hearts-scoring',
      ],
    },
    hearts
  ),
];

const puzzle = 'word-tiles-puzzle-';
async function placement(
  a: Player,
  word: string,
  cells: string[],
  score: number
) {
  for (const [i, square] of cells.entries()) {
    const letter = word.charAt(i);
    const tile = a.page
      .locator(
        '[data-testid^="word-tiles-puzzle-rack-"][aria-label^="' +
          letter +
          ',"]:not([aria-label*="return"])'
      )
      .first();
    await tile.click();
    await a.loc(puzzle + 'cell-' + square).press('Enter');
    await a.attribute(puzzle + 'cell-' + square, 'data-letter', letter);
  }
  await a.see(puzzle + 'preview', word);
  await a.see(puzzle + 'preview', '= ' + String(score) + ' points');
}
async function authorChallenge(d: Director, a: Player) {
  await d.step(
    ['draft', 'Author', 'A'],
    'Create a private one-move challenge',
    'The empty board has the requested rack and target',
    async () => {
      await a.hit(
        H.gameMenu('word-tiles'),
        H.gameChoice('puzzle-build'),
        'content-create-puzzle'
      );
      const rack = a.loc('word-tiles-editor-rack').locator('input');
      const target = a.loc('word-tiles-editor-target').locator('input');
      await rack.fill('ZOOKEAR');
      await target.fill('60');
      await expect(rack).toHaveValue('ZOOKEAR');
      await expect(target).toHaveValue('60');
      await a.see('content-preview');
    }
  );
  await d.step(
    ['preview', 'Author', 'A'],
    'Preview the challenge',
    'The one-move challenge uses the new rack and a target of 60',
    async () => {
      await a.hit('content-preview');
      await a.see('content-author-preview', 'ZOOKEAR');
      await a.see('content-author-preview', '60 points');
    }
  );
  await d.step(
    ['test', 'Author', 'A'],
    'Start a private playtest',
    'The board asks for at least sixty points in one move',
    async () => {
      await a.hit(
        'content-step-done',
        'content-open-publish',
        'content-start-playtest',
        'content-open-playtest'
      );
      await a.see(puzzle + 'target', '60 points');
      await a.see(puzzle + 'rack');
    }
  );
}
async function challenge(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await authorChallenge(d, a);
  await d.step(
    ['oak', 'Attempt', 'A'],
    'Place OAK from g8 to i8',
    'The preview scores fourteen points',
    () =>
      new Promise<void>((resolve) => {
        resolve(placement(a, 'OAK', ['g8', 'h8', 'i8'], 14));
      })
  );
  await d.step(
    ['short', 'Attempt', 'A'],
    'Submit the lower-scoring word',
    'The board records fourteen and offers another attempt',
    async () => {
      await a.hit(puzzle + 'submit');
      await a.see(puzzle + 'score', '14 of 60');
      await a.see(puzzle + 'rack');
      await a.see(puzzle + 'submit');
    }
  );
  await d.step(
    ['zoo', 'Attempt', 'A'],
    'Place ZOO from f8 to h8',
    'The triple letter and double word yield 64 points',
    () =>
      new Promise<void>((resolve) => {
        resolve(placement(a, 'ZOO', ['f8', 'g8', 'h8'], 64));
      })
  );
  await d.step(
    ['solved', 'Attempt', 'A'],
    'Submit ZOO',
    'The challenge is solved in one placement',
    async () => {
      await a.hit(puzzle + 'submit');
      await a.see(puzzle + 'score', '64 of 60');
      await a.absent(puzzle + 'submit');
      await a.absent(puzzle + 'rack');
      await a.see('puzzle-attempt-status-figures', '64');
    }
  );
}
endings.push({
  spec: journey({
    id: 'one-move',
    title: 'From OAK to ZOO',
    description:
      'Build a Word Tiles challenge, miss its target and solve it on the same rack.',
    roles: ['Creator and solver'],
    routes: spaceRoutes,
    features: ['games', 'word-tiles', 'puzzles'],
    states: ['draft', 'preview', 'playtest', 'below target', 'solved'],
    sources: ['word-tiles/word-tiles-challenges'],
  }),
  perform: challenge,
});
