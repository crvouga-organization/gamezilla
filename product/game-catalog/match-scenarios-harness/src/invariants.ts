import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { InvariantSpec } from '@platform/deterministic-scenario-shared/target';
import type { Choice } from './choices';
import { INVARIANT } from './doubts';
import type { MatchWorld } from './world';

type Subject = keyof typeof INVARIANT;

type Told = Pick<
  InvariantSpec,
  'contract' | 'guarantee' | 'scope' | 'severity' | 'evidence' | 'basis'
> &
  Partial<Pick<InvariantSpec, 'domain'>>;

const SPECS = 'product/play/specs';

const WHILE_PLAYING: Readonly<Partial<Record<Subject, Told>>> = {
  oneResult: {
    contract:
      'A matched game ends once, in the way its rules, its people or its clock ended it. Whatever arrives later is told that the game is over and changes nothing.',
    guarantee: 'safety',
    scope: 'the ending of every matched game, in its record and in its room',
    severity: 'critical',
    evidence: 'the game before, as it should be and as it is',
    basis: `${SPECS}/matched-game-over.feature, ${SPECS}/matched-game-results.feature and ${SPECS}/matched-game-abort.feature`,
  },
  movesStay: {
    contract:
      'Every accepted move of the person to move stands on the board exactly once and stays there; a refused or repeated move changes nothing.',
    guarantee: 'transaction',
    scope: 'board, history and count of moves after every change',
    severity: 'critical',
    evidence: 'the board before, as the accepted moves make it and as it is',
    basis: `${SPECS}/matched-game-turns.feature`,
  },
  turns: {
    contract:
      'After an accepted move the turn passes to the side that moves next; nothing else passes it on.',
    guarantee: 'safety',
    scope: 'the side to move after every change',
    severity: 'critical',
    evidence: 'the game before, as it should be and as it is',
    basis: `${SPECS}/matched-game-turns.feature`,
  },
  thinking: {
    contract:
      'Only the side to move spends time, exactly as long as it thinks, once everybody made a first move; an accepted move adds the increment, and in a daily game gives everybody the full days again.',
    guarantee: 'safety',
    scope: 'the clocks after every change',
    severity: 'high',
    evidence: 'the clocks before, as thinking makes them and as they are',
    basis: `${SPECS}/matched-game-clock.feature and ${SPECS}/matched-game-daily-clock.feature`,
  },
  flag: {
    contract:
      'The clock ends a matched game exactly when the time of the side to move is used up, never earlier, and before anything that arrives at that moment. A missed first move aborts a pair and draws a larger group; a win on time needs a side that can still win.',
    guarantee: 'safety',
    scope: 'every ending by the clock, and everything that arrives after it',
    severity: 'critical',
    evidence: 'the moment, the clocks and the ending',
    basis: `${SPECS}/matched-game-clock.feature, ${SPECS}/matched-game-cannot-win.feature and ${SPECS}/four-seat-matchmaking.feature`,
  },
  seats: {
    contract:
      'In a game with a time for each turn, the computer plays for a person who left or let the time run out, soon and by the rules, and for nobody else. The person gets the side back by asking for it or by playing on their turn. The last person who stayed wins, or the game is aborted when it was not under way yet.',
    guarantee: 'safety',
    scope: 'who plays each side, and until when, after every change',
    severity: 'critical',
    evidence: 'the game before, as it should be and as it is',
    basis: 'product/games/hearts/specs/hearts-matched-turn-limit.feature',
  },
  draws: {
    contract:
      'A matched game is drawn by agreement only when everybody agreed to an offer that still stands. An offer ends when somebody it was made to declines it or moves.',
    guarantee: 'safety',
    scope: 'draw offers and drawn games',
    severity: 'critical',
    evidence: 'the offer before, as its people left it and as it is',
    basis: `${SPECS}/matched-game-draw-offers.feature and ${SPECS}/multi-seat-games.feature`,
  },
  setups: {
    contract:
      'Everybody chooses a complete setup once; it is final, and play begins when all have chosen.',
    guarantee: 'safety',
    scope: 'games that begin with a private setup',
    severity: 'high',
    evidence: 'who is ready before, who chose and who is ready now',
    basis: `${SPECS}/matched-game-private-setup.feature`,
  },
  answers: {
    contract:
      'A person is told what happened: a confirmed command took effect or changed nothing because it was repeated, a refused one did not, and the refusal names a reason that was true between the command and its answer. The same command is answered alike however often it arrives. Only a move that arrives again after its game is over may find the room of the game emptied, and is then told that the game is unavailable.',
    guarantee: 'transaction',
    scope: 'every answered command, from any device',
    severity: 'high',
    evidence: 'the command, the reasons that were true and the answer',
    basis: `${SPECS}/matched-game-over.feature, ${SPECS}/matched-game-turns.feature, ${SPECS}/matched-game-draw-offers.feature, ${SPECS}/matched-game-rematch.feature and ${SPECS}/finding-an-opponent.feature`,
  },
  record: {
    contract:
      'The record of a live matched game only takes over what its room decided, and never goes back to something older.',
    guarantee: 'safety',
    scope: 'games whose room decides while they are live',
    severity: 'critical',
    evidence: 'the record and every state the room decided',
    basis: `${SPECS}/matched-game-record.feature and ${SPECS}/matched-game-recovery.feature`,
  },
  oldNews: {
    contract:
      'News that reaches the room of a matched game late changes nothing: the room never shows or decides from a state that is already past.',
    guarantee: 'recovery',
    scope: 'every publication that reaches a match room',
    severity: 'high',
    evidence: 'the room before and after the news, and all states of the game',
    basis: `${SPECS}/matched-game-abort.feature, ${SPECS}/matched-game-recovery.feature and ${SPECS}/matched-game-draw-offers.feature`,
  },
  rooms: {
    contract:
      'The room of a matched game deals with everything it is sent, old news and scheduled work included: it decides, refuses or ignores, and never fails by itself.',
    guarantee: 'safety',
    scope: 'every message, all scheduled work and live play in a match room',
    severity: 'medium',
    evidence: 'the room, what it was dealing with and its error',
    basis: `${SPECS}/matched-game-abort.feature, platform/room/room-server/src/room-server-entries.ts and product/infrastructure/infra-observability-server/src/pipeline-alerts.ts`,
  },
  rematches: {
    contract:
      'A rematch begins only when everybody agreed after a finished game, at the same clock, and gives everybody the next side.',
    guarantee: 'safety',
    scope: 'rematch offers and the games they begin',
    severity: 'high',
    evidence: 'the finished game, its offer and the new game',
    basis: `${SPECS}/matched-game-rematch.feature and ${SPECS}/four-seat-matchmaking.feature`,
  },
  beginnings: {
    contract:
      'A matched game begins fresh, with full clocks and no offers, for exactly the people who were waiting for this game and this clock.',
    guarantee: 'safety',
    scope: 'every matched game when it begins',
    severity: 'critical',
    evidence: 'the new game and the searches it ended',
    basis: `${SPECS}/finding-an-opponent.feature and ${SPECS}/finding-an-opponent-clock-choices.feature`,
  },
  oneGame: {
    contract:
      'Nobody has two unfinished matched games, and nobody looks for an opponent while playing one.',
    guarantee: 'safety',
    scope: 'every new game and every new search',
    severity: 'critical',
    evidence: 'the person and the game they are still playing',
    basis: `${SPECS}/finding-an-opponent.feature and ${SPECS}/matched-game-rematch.feature`,
  },
  range: {
    contract:
      'People are only paired when each of them accepts the rating of every other after the time they waited: 50 points at first, 10 more every second, at most 400.',
    guarantee: 'safety',
    scope: 'every game that a search began',
    severity: 'high',
    evidence: 'the people, their ratings and how long they waited',
    basis: 'platform/matchmaking/specs/rating-ranges.feature',
  },
  sides: {
    contract:
      'The person who had the first side more often than the second gets the second side next.',
    guarantee: 'safety',
    scope: 'every game of two people that a search began',
    severity: 'medium',
    evidence: 'the seats and both side balances',
    basis: `${SPECS}/matched-game-sides.feature`,
  },
  searchEnds: {
    contract:
      'A search begins only because its person asked for it, and is tied to their space and ends on pairing, withdrawal or lease expiry. An expired search cannot pair. A search that was withdrawn before it began never begins.',
    guarantee: 'safety',
    scope: 'every search for an opponent',
    severity: 'high',
    evidence: 'the search and what ended it',
    basis: `${SPECS}/finding-an-opponent.feature, ${SPECS}/finding-an-opponent-devices.feature and platform/matchmaking/specs/search-identity.feature`,
  },
  assignment: {
    contract:
      'When a match is saved, every seat keeps its original search identity and choice and both the search and player record point to that game. Nobody else is assigned to it.',
    guarantee: 'transaction',
    scope: 'every new match formed from waiting searches',
    severity: 'critical',
    evidence:
      'the waiting searches, the new game and its assigned search and player records',
    basis: `${SPECS}/finding-an-opponent.feature and ${SPECS}/four-seat-matchmaking.feature`,
  },
  ratings: {
    contract:
      'A finished matched game moves the rating of each of its people for its speed exactly once and the right way: up for the winner, down for the loser, unchanged for a draw between equals. An aborted game and everybody else keep their ratings.',
    guarantee: 'transaction',
    scope: 'the ratings of everybody after every change',
    severity: 'critical',
    evidence: 'the ratings before and after, and the games that finished',
    basis: `${SPECS}/matched-game-ratings.feature and ${SPECS}/shared-victories.feature`,
  },
  notices: {
    contract:
      'Only the people of a daily game get notices of it. A turn notice comes to the person to move, a result notice tells everybody how the game ended for them and why, and stays until its person dismisses it, then never comes back.',
    guarantee: 'safety',
    scope: 'every change of a notice',
    severity: 'medium',
    evidence: 'the notice before and after, and its game',
    basis: `${SPECS}/matched-game-result-notices.feature and ${SPECS}/matched-game-turn-notices.feature`,
  },
  shownAlike: {
    contract:
      'Everybody is shown every accepted move and the result as soon as they count: the same board, turn and ending that the matched game really has. Once the connections are back, the clocks and offers are the same too.',
    guarantee: 'safety',
    scope: 'every matched game as its record and its room show it together',
    severity: 'critical',
    evidence: 'the game as it is, as it is shown and as it is recorded',
    basis: `${SPECS}/matched-game-turns.feature, ${SPECS}/matched-game-results.feature and ${SPECS}/matched-game-recovery.feature`,
  },
  roomRests: {
    contract:
      'A finished matched game leaves no alarm in its room: nothing wakes the room for a game that is over.',
    domain: 'resources',
    guarantee: 'resource',
    scope: 'the room of every matched game that is over',
    severity: 'medium',
    evidence: 'the game, its ending and the moment of the alarm',
    basis: 'product/app-shell/specs/cost-efficiency.openslo.yaml',
  },
};

const AFTER_ALL_TROUBLE: Readonly<Partial<Record<Subject, Told>>> = {
  noticesArrive: {
    contract:
      'Soon after a change of a daily game the person to move has one unread turn notice about this turn, nobody else has one, and once it is over everybody has a result notice.',
    guarantee: 'eventual',
    scope: 'the notices of every daily game once deliveries are done',
    severity: 'medium',
    evidence: 'the game, the person and their notices',
    basis: `${SPECS}/matched-game-turn-notices.feature and ${SPECS}/matched-game-result-notices.feature`,
  },
  recordCatchesUp: {
    contract:
      'The result of a live matched game reaches its record soon, also when the device that ended it disappears, so that ratings move and everybody can play again.',
    guarantee: 'eventual',
    scope: 'games that ended in their room',
    severity: 'high',
    evidence: 'the ending in the room and the record',
    basis: `${SPECS}/matched-game-over.feature and ${SPECS}/matched-game-ratings.feature`,
  },
  endsByItself: {
    contract:
      'A matched game with a clock ends by itself soon after the time is used up, also when nobody looks at it.',
    guarantee: 'liveness',
    scope: 'every matched game with a clock',
    severity: 'high',
    evidence: 'the game that goes on',
    basis: `${SPECS}/matched-game-clock.feature and ${SPECS}/matched-game-daily-clock.feature`,
  },
  alwaysAnswered: {
    contract:
      'Every command that a device sent is answered once the connections are back.',
    guarantee: 'recovery',
    scope: 'every command of every device',
    severity: 'high',
    evidence: 'the command that still waits',
    basis: `${SPECS}/matched-game-offline.feature and ${SPECS}/matched-game-recovery.feature`,
  },
  paired: {
    contract:
      'People who wait for the same game and clock and accept each other are paired; nobody has to look again for it.',
    guarantee: 'liveness',
    scope: 'everybody who has waited for a minute without trouble',
    severity: 'high',
    evidence: 'the people who still wait, their ratings and since when',
    basis:
      'platform/matchmaking/specs/waiting-for-a-match.feature and platform/matchmaking/specs/complete-groups.feature',
  },
  roomEmpties: {
    contract:
      'Once the result of a matched game is saved, its room keeps nothing: what the app stores does not grow with the games that were played in the past.',
    domain: 'resources',
    guarantee: 'resource',
    scope: 'the room of every matched game that is over',
    severity: 'medium',
    evidence: 'the game, its ending and how many entries its room still keeps',
    basis: 'product/app-shell/specs/cost-efficiency.openslo.yaml',
  },
  outboxEmpty: {
    contract:
      'Once the trouble is over, all work of the outbox that is due gets done, and no delivery fails more often than its retry policy allows.',
    domain: 'resources',
    guarantee: 'resource',
    scope: 'every delivery of the outbox',
    severity: 'high',
    evidence:
      'the deliveries that are left, their failed tries and when they were due',
    basis:
      'product/app-shell/specs/background-work.openslo.yaml and platform/outbox/outbox-shared/src/types.ts',
  },
};

function isSubject(name: string): name is Subject {
  return name in INVARIANT;
}

function invariantsOf(
  told: Readonly<Partial<Record<Subject, Told>>>,
  timing: InvariantSpec['timing']
): readonly SystemInvariant<MatchWorld>[] {
  return Object.entries(told).flatMap(([subject, spec]) => {
    if (!isSubject(subject)) return [];
    const id = INVARIANT[subject];
    return [
      {
        domain: 'multiplayer',
        ...spec,
        id,
        timing,
        needs: ['virtualTime'],
        trust: 'proven',
        check: ({ surface }) => {
          const doubt = surface.ledger.doubts.about(id);
          if (doubt !== null)
            throw new BrokenContract(
              doubt.claim,
              JSON.stringify(doubt.evidence)
            );
        },
      },
    ];
  });
}

export const MATCH_INVARIANTS: readonly SystemInvariant<MatchWorld>[] = [
  ...invariantsOf(WHILE_PLAYING, 'step'),
  ...invariantsOf(AFTER_ALL_TROUBLE, 'settled'),
];

const DURING_PLAY: ReadonlySet<string> = new Set([
  INVARIANT.movesStay,
  INVARIANT.turns,
  INVARIANT.thinking,
  INVARIANT.draws,
  INVARIANT.setups,
  INVARIANT.rematches,
]);

export const SEARCH_INVARIANTS = MATCH_INVARIANTS.filter(
  ({ id }) => !DURING_PLAY.has(id)
);

const ONLY_FOR: Readonly<Record<string, (choice: Choice) => boolean>> = {
  [INVARIANT.setups]: ({ play }) => play === 'setup',
  [INVARIANT.seats]: ({ turnMs }) => turnMs !== null,
  [INVARIANT.sides]: ({ seats }) => seats === 2,
};

export function matchInvariants(
  choices: readonly Choice[]
): readonly SystemInvariant<MatchWorld>[] {
  return MATCH_INVARIANTS.filter(({ id }) => {
    const concerns = ONLY_FOR[id];
    return concerns === undefined || choices.some(concerns);
  });
}
