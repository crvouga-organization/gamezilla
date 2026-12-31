import { expect } from '@playwright/test';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import {
  resignMultiplayerJourney,
  tapFindOpponent,
} from '@product/app-shell-harness/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { deal, hand, mover } from './actions/arcade';
import { playOpening, seeMatchResult } from './actions/match-board';
import { command, opening } from './actions/matches';
import { accounts } from './actions/people';
import { profileResults, queue } from './actions/play';
import { hosting } from './actions/variants';

const outlook = 'multiplayer-waiting-outlook';
const helpButton = 'multiplayer-while-waiting';

async function eventually(p: Player, id: string, text: string, ms: number) {
  await expect(p.loc(id)).toContainText(text, { timeout: ms });
  await p.see(id, text);
}
async function chooseClock(p: Player, clock: string) {
  await openGameSetupInSpace(p.ui, 'chess', 'multiplayer');
  await chooseMultiplayerTimeControl(p.ui, clock);
}
async function stillSearching(p: Player) {
  await p.see('multiplayer-waiting');
  await p.see(H.navBack);
  await p.absent('multiplayer-game');
}
async function emptyQueue(d: Director, a: Player) {
  await d.step(
    ['young', 'Waiting', 'A'],
    'Read the line under a new search',
    'It says what happens as soon as an opponent is found',
    async () => {
      await a.hit('multiplayer-search-details');
      await a.see(outlook, 'The game starts here as soon as an opponent');
      await stillSearching(a);
    }
  );
  await d.step(
    ['slow', 'Waiting', 'A'],
    'Wait half a minute with nobody else in the queue',
    'The line says nobody else is looking and the search goes on',
    async () => {
      const reason = 'Nobody else is looking for this game with your settings';
      await eventually(a, outlook, reason, 45000);
      await stillSearching(a);
    }
  );
}
async function slowSearch(d: Director) {
  await hosting(d);
  await queue(d, 'A');
  const a = d.actor('A'),
    b = d.actor('B');
  await emptyQueue(d, a);
  await d.step(
    ['elsewhere', 'Another clock', 'B'],
    'Basil looks for an opponent at 10+0',
    'Alice is offered the clock where somebody waits now',
    async () => {
      await chooseClock(b, '10+0');
      await tapFindOpponent(b.ui);
      await b.see('multiplayer-waiting');
      await eventually(a, helpButton, 'Search options', 45000);
      await a.hit(helpButton);
      await a.see('multiplayer-other-clock', '10+0');
      await a.see('multiplayer-other-clock', '1 player is looking there now');
    }
  );
  await d.step(
    ['switch', 'Another clock', 'A'],
    'Search at the offered clock instead',
    'Both players share one 10+0 game',
    async () => {
      await a.hit('multiplayer-other-clock');
      await b.see('multiplayer-game');
      const game = await b.loc('multiplayer-game').getAttribute('data-game-id');
      if (!game) throw Error('Missing game identity');
      await d.together(d.all, async (p) => {
        await p.attribute('multiplayer-game', 'data-game-id', game);
        await p.see('multiplayer-time-control', '10+0');
      });
    }
  );
}
async function claimedWin(d: Director) {
  const { white, black } = await opening(d);
  const connection = black.page.context();
  try {
    await d.step(
      ['gone', 'Connection', black.id],
      'Black loses the connection',
      'White is told who is away and sees the wait counted down',
      async () => {
        await connection.setOffline(true);
        await black.page.reload();
        await black.see(H.statusConnectionMissing);
        const words = 'You may claim the win or a draw in';
        await eventually(white, 'multiplayer-announcement', words, 30000);
        await white.absent('multiplayer-claim-win');
      }
    );
    await d.step(
      ['minute', 'Connection', white.id],
      'Keep Black away for a full minute',
      'The game goes on and White may now claim the win',
      async () => {
        const words = 'You may claim the win or a draw.';
        await eventually(white, 'multiplayer-announcement', words, 80000);
        await white.attribute('multiplayer-game', 'data-outcome', 'ongoing');
      }
    );
    await d.step(
      ['claim', 'Result', white.id],
      'Claim the win',
      'White wins because the other player stayed away',
      async () => {
        await command(white, 'multiplayer-claim-win');
        await white.attribute('multiplayer-game', 'data-outcome', 'white');
        await white.see('multiplayer-announcement', 'You won');
        await white.see('multiplayer-announcement', 'stayed away');
      }
    );
  } finally {
    await connection.setOffline(false);
  }
  await d.step(
    ['return', 'Result', black.id],
    'Reconnect Black',
    'Black sees the loss and that being away caused it',
    async () => {
      await black.absent(H.statusConnectionMissing);
      await black.attribute('multiplayer-game', 'data-outcome', 'white');
      await black.see('multiplayer-announcement', 'You lost');
      await black.see('multiplayer-announcement', 'You were away');
    }
  );
}
async function chooseStakes(d: Director, a: Player, b: Player) {
  const note = 'multiplayer-stakes-note';
  await d.step(
    ['stakes', 'Stakes', d.all],
    'Alice asks for a rated game and Basil for a casual one',
    'Each is told what the choice means for their rating',
    async () => {
      await d.together(d.all, (p) => chooseClock(p, '5+0'));
      await a.hit('multiplayer-stakes-rated');
      await b.hit('multiplayer-stakes-casual');
      await a.see(note, 'The result counts toward your rating');
      await b.see(note, 'Your rating stays the same');
    }
  );
  await d.step(
    ['wait', 'Matchmaking', d.all],
    'Look for a rated and a casual opponent at the same time',
    'Both searches stay open with their own stakes',
    async () => {
      await d.together(d.all, async (p) => {
        await tapFindOpponent(p.ui);
        await stillSearching(p);
      });
      await a.see('multiplayer-stakes-shown', 'Rated');
      await b.see('multiplayer-stakes-shown', 'Casual');
    }
  );
}
async function switchToCasual(d: Director, a: Player, b: Player) {
  await d.step(
    ['offer', 'Search options', 'A'],
    'Look for a casual opponent at the same clock',
    'Alice can read the rating consequence before switching',
    async () => {
      await expect(a.loc(helpButton)).toBeVisible({ timeout: 45000 });
      await a.hit(helpButton);
      await a.see('multiplayer-other-stakes', 'Your rating stays the same');
      await a.see('multiplayer-stakes-shown', 'Rated');
    }
  );
  await d.step(
    ['switch', 'Matchmaking', d.all],
    'Alice switches to Casual',
    'Both players join the same game',
    async () => {
      await a.hit('multiplayer-other-stakes');
      await a.see('multiplayer-game');
      const key = await a.loc('multiplayer-game').getAttribute('data-game-id');
      if (!key) throw Error('No game identity');
      await b.attribute('multiplayer-game', 'data-game-id', key);
    }
  );
}

async function casualMatch(d: Director) {
  await hosting(d, d.all, accounts);
  const a = d.actor('A'),
    b = d.actor('B');
  await chooseStakes(d, a, b);
  await switchToCasual(d, a, b);
  await d.step(
    ['casual', 'Stakes', d.all],
    'Look at the terms of the shared game',
    'Both players see that it is casual',
    () => d.together(d.all, (p) => p.see('multiplayer-stakes-shown', 'Casual'))
  );
  await d.step(
    ['moves', 'Blitz', d.all],
    'Play e4 and e5',
    'The same moves reach both boards',
    () => playOpening(a, b)
  );
  await d.step(
    ['resigned', 'Result', 'B'],
    'Basil resigns',
    'Both results say the rating did not change',
    async () => {
      await resignMultiplayerJourney(b.ui);
      await d.together(d.all, (p) =>
        seeMatchResult(p, p === a ? 'You won' : 'You lost', 'casual')
      );
    }
  );
  await profileResults(d, 'casual');
}
async function sendReport(from: Player) {
  await from.hit('multiplayer-report');
  await from.see('multiplayer-report-send');
  await from.verify('What a report does', async () => {
    const words = from.page.getByText('Until then nothing changes');
    await expect(words).toBeVisible();
    return await words.innerText();
  });
  await from.hit('multiplayer-report-send');
  await from.see('multiplayer-report-sent', 'A person will look at this match');
  await from.hit('multiplayer-report-done');
}
async function reportOpponent(d: Director) {
  const { white, black } = await opening(d);
  await d.step(
    ['resigned', 'Result', black.id],
    'Black resigns',
    'White won and both players can report their opponent',
    async () => {
      await command(black, 'multiplayer-resign');
      await black.hit('multiplayer-confirm', 'multiplayer-dismiss');
      await d.together(d.all, async (p) => {
        const result = p === white ? 'You won' : 'You lost';
        await p.see('multiplayer-announcement', result);
        await p.hit('game-result-close');
        await p.see('multiplayer-report');
      });
    }
  );
  await d.step(
    ['report', 'Fair play', white.id],
    'White reports Black for unfair play',
    'White learns that a person will look. Black keeps the same result and is told nothing.',
    async () => {
      await sendReport(white);
      await black.absent('multiplayer-report-sent');
      await black.hit('game-show-result');
      await black.see('multiplayer-announcement', 'You lost');
      await black.see('multiplayer-casual-result', 'rating unchanged');
    }
  );
}
const standIns = (p: Player) =>
  p.page.locator('[data-testid$="-stand-in"]:visible');
async function standInPlays(d: Director, quiet: Player) {
  const others = d.all.replace(quiet.id, '');
  await d.step(
    ['quiet', 'Turn limit', quiet.id],
    quiet.meta.name + ' lets thirty seconds pass without a card',
    'A stand-in plays that hand and the other three keep playing',
    async () => {
      await expect(quiet.loc('multiplayer-take-seat-back')).toBeVisible({
        timeout: 45000,
      });
      await quiet.see('multiplayer-take-seat-back');
      await d.together(others, (p) =>
        p.verify('One stand-in at the table', async () => {
          await expect(standIns(p)).toHaveCount(1);
          return await standIns(p).innerText();
        })
      );
      await quiet.verify('The stand-in played one card', async () => {
        await expect(hand(quiet)).toHaveCount(12, { timeout: 15000 });
        return '12 cards left';
      });
    }
  );
}
async function standIn(d: Director) {
  await deal(d);
  const quiet = await mover(d);
  await standInPlays(d, quiet);
  const next = await mover(d);
  await d.step(
    ['play-on', 'Turn limit', next.id],
    next.meta.name + ' plays the next card',
    'The trick goes on without waiting for the player who stopped',
    async () => {
      await hand(next)
        .and(next.page.locator('[aria-disabled=false]'))
        .first()
        .click();
      await next.verify('One card played', async () => {
        await expect(hand(next)).toHaveCount(12);
        return '12 cards left';
      });
    }
  );
  await d.step(
    ['back', 'Return', quiet.id],
    'Take back the side',
    'No stand-in is left and all four people are playing',
    async () => {
      await command(quiet, 'multiplayer-take-seat-back');
      await quiet.absent('multiplayer-take-seat-back');
      await d.together(d.all, (p) =>
        p.verify('No stand-in at the table', async () => {
          await expect(standIns(p)).toHaveCount(0);
          return 'Four people';
        })
      );
    }
  );
}
async function matchReactions(d: Director) {
  const { white, black } = await opening(d);
  await d.step(
    ['acknowledge', 'Reactions', white.id],
    'White chooses Well played',
    'Black sees the phrase and White still has the move',
    async () => {
      await white.hit('match-react');
      await white.hit('react-well-played');
      await black.see('match-react', 'Well played');
      await white.see('multiplayer-announcement', 'Your turn');
    }
  );
  await d.step(
    ['quiet', 'Reactions', black.id],
    'Black mutes reactions in one press and turns them back on',
    'The phrase disappears and stays gone after unmuting',
    async () => {
      await black.hit('match-mute');
      await black.see('match-mute', 'Unmute');
      await black.absent('match-react');
      await black.hit('match-mute');
      await black.see('match-react', 'React');
    }
  );
  await d.step(
    ['farewell', 'Result', black.id + white.id],
    'Black resigns and White sends Good game',
    'Black sees the sign-off alongside the same result',
    async () => {
      await command(black, 'multiplayer-resign');
      await black.hit('multiplayer-confirm', 'multiplayer-dismiss');
      await white.see('multiplayer-announcement', 'You won');
      await white.hit('match-react');
      await white.hit('react-good-game');
      await black.see('match-react', 'Good game');
      await black.see('multiplayer-announcement', 'You lost');
    }
  );
}

export const matchedPlay: Plan[] = [
  {
    spec: journey({
      id: 'match-reactions',
      title: 'A quiet game and a friendly goodbye',
      description:
        'Both players can acknowledge a move, mute the other player and say goodbye on the result screen.',
      features: ['games', 'matchmaking', 'chess'],
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      states: ['playing', 'reaction', 'muted', 'unmuted', 'finished'],
      sources: ['play/match-reactions'],
    }),
    perform: matchReactions,
  },
  {
    spec: journey({
      id: 'slow-search',
      title: 'Something to do while a search is slow',
      description:
        'Alice waits alone, learns why, and then takes the clock where Basil is waiting.',
      features: ['games', 'matchmaking', 'chess'],
      roles: ['Waiting player', 'Player at another clock'],
      routes: spaceRoutes,
      states: ['waiting', 'nobody else', 'other clock', 'matched'],
      sources: ['play/finding-an-opponent-slow-search'],
    }),
    perform: slowSearch,
  },
  {
    spec: journey({
      id: 'claimed-win',
      title: 'Claim the win from an absent opponent',
      description:
        'Black loses the connection for a minute. White claims the win and Black returns to an honest result.',
      features: ['games', 'matchmaking', 'chess', 'recovery'],
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      states: ['playing', 'away', 'claimable', 'won', 'returned'],
      sources: ['play/matched-game-away-claim'],
    }),
    perform: claimedWin,
  },
  {
    spec: journey({
      id: 'casual-match',
      title: 'Changing a rated search to casual',
      description:
        'Alice and Basil wait separately until Alice switches to casual. Both see the same game and neither rating changes.',
      features: ['games', 'matchmaking', 'chess'],
      roles: ['Switching player', 'Casual player'],
      routes: spaceRoutes,
      states: [
        'choice',
        'waiting',
        'offer',
        'switch',
        'casual',
        'resigned',
        'unchanged rating',
        'activity',
        'standings',
      ],
      sources: ['play/matched-game-casual', 'play/matched-game-profile'],
    }),
    perform: casualMatch,
  },
  {
    spec: journey({
      id: 'report-opponent',
      title: 'Report an opponent after a matched game',
      description:
        'Black resigns and White reports unfair play. The report only asks a person to look: Black keeps the same result and is told nothing. The review list and the daily limit are checked by the functional suite.',
      features: ['games', 'matchmaking', 'chess'],
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      states: ['playing', 'resigned', 'report explained', 'report sent'],
      sources: ['play/matched-game-report'],
    }),
    perform: reportOpponent,
  },
  {
    spec: journey({
      id: 'hearts-stand-in',
      title: 'Hearts goes on when a player stops',
      description:
        'One of four matched players lets a turn run out. A stand-in plays until that player takes the side back.',
      features: ['games', 'matchmaking', 'hearts'],
      roles: ['Player', 'Player', 'Player', 'Player'],
      routes: spaceRoutes,
      states: ['dealt', 'turn limit', 'stand-in', 'side taken back'],
      sources: ['hearts/hearts-matched-turn-limit'],
    }),
    perform: standIn,
  },
];
