import { present } from '@platform/assert-shared/present';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { RoomState } from '@platform/room-shared/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { DrawWord } from './draw-offer';
import { expectedAnswerTo, NO_DRAW_TALK, talkedAboutDraw } from './draw-offer';
import { anyOf, anyPick, chosen, drawsFrom, nextPick } from './draws';
import type { Table } from './table';
import {
  currentGame,
  deviceOf,
  mustSend,
  personAt,
  seatedSides,
  WATCHER,
} from './table';
import type { Trick } from './table-attempts';
import { mover, TRICKS, trial } from './table-attempts';
import { agreeToRematch } from './table-opening';
import { inputFor, openTurns, ownHand, playOffered, tryOn } from './table-play';
import { openRoom } from './table-room';

const AFTER_THE_END = 4;

function running(table: Table): boolean {
  return openTurns(table).length > 0;
}

function clearNotes(table: Table): void {
  table.attempts.length = 0;
  table.undone.length = 0;
  table.drawAnswers.length = 0;
}

const move = defineAction<Table, [number]>({
  name: 'move',
  enabled: running,
  weight: 4,
  sample: () => (rng) => [anyPick(rng)],
  act: (table, pick) => {
    clearNotes(table);
    playOffered(table, 'move', (_turn, offers) => chosen(offers, pick));
  },
});

const hurry = defineAction<Table, [number, number]>({
  name: 'hurry',
  enabled: running,
  weight: 2,
  sample: () => (rng) => [2 + (anyPick(rng) % 8), anyPick(rng)],
  act: (table, plies, pick) => {
    clearNotes(table);
    let next = pick;
    for (let ply = 0; ply < plies && running(table); ply += 1) {
      next = nextPick(next);
      const at = next;
      playOffered(table, 'move', (_turn, offers) => chosen(offers, at));
    }
  },
});

const botMove = defineAction<Table, [number, number]>({
  name: 'botMove',
  enabled: (table) =>
    running(table) &&
    table.game.shared.turnGame.capabilities['vs-bot'] !== undefined,
  weight: 1,
  sample: () => (rng) => [anyPick(rng) % 3, anyPick(rng)],
  act: (table, level, pick) => {
    clearNotes(table);
    const bots = present(
      table.game.shared.turnGame.capabilities['vs-bot'],
      'a bot move needs a game with bots'
    ).bots;
    const { fen } = currentGame(table.state);
    const [turn] = openTurns(table);
    if (turn === undefined) return;
    const action =
      (table.fault.botChooses ?? bots.choose)?.(
        fen,
        chosen(bots.difficulties, level),
        drawsFrom(pick),
        ownHand(table, turn.side)
      ) ?? null;
    tryOn(table, {
      kind: 'bot',
      person: personAt(table, turn.side),
      side: turn.side,
      input: inputFor(table, turn.kind, action ?? 'no choice'),
      expected: 'accepted',
    });
  },
});

const trick = defineAction<Table, [Trick, number]>({
  name: 'trick',
  enabled: (table) => running(table) || table.tried < AFTER_THE_END,
  weight: 3,
  sample: () => (rng) => [anyOf(TRICKS, rng), anyPick(rng)],
  act: (table, kind, pick) => {
    clearNotes(table);
    if (!running(table)) table.tried += 1;
    const planned = trial(table, kind, pick);
    if (planned !== null) tryOn(table, planned);
  },
});

function reread(state: RoomState): RoomState {
  const stored = JSON.stringify(state);
  const read: unknown = JSON.parse(stored);
  const next: RoomState = {};
  for (const [key, value] of Object.entries(read ?? {}))
    next[asKeyword(key)] = value;
  return next;
}

const retryMove = defineAction<Table>({
  name: 'retryMove',
  enabled: (table) => table.latest !== null,
  act: (table) => {
    clearNotes(table);
    tryOn(table, {
      ...present(table.latest, 'a previously accepted move or commitment'),
      kind: 'again',
      side: null,
      expected: 'refused',
    });
  },
});

const restart = defineAction<Table, [number]>({
  name: 'restart',
  weight: 0.8,
  sample: (table) => (rng) => [anyPick(rng) % (table.devices.size + 1)],
  act: (table, who) => {
    clearNotes(table);
    const room = openRoom(table.game.shared, table.fault);
    const person = [...table.devices.keys()][who - 1];
    if (person === undefined) {
      table.room = room;
      table.state = reread(table.state);
    } else {
      const { state } = deviceOf(table, person);
      table.devices.set(person, { room, state: reread(state) });
    }
    table.restarts += 1;
    table.note = person === undefined ? 'server restarted' : 'device restarted';
  },
});

export function offersUndo(table: Table): boolean {
  const { rules, games } = table.room;
  return (
    rules.setup === undefined &&
    rules.hands === undefined &&
    games.capability(rules.id, 'vs-human')?.localPlayers === true
  );
}

const undo = defineAction<Table>({
  name: 'undo',
  enabled: (table) =>
    running(table) &&
    offersUndo(table) &&
    table.plies.length > 0 &&
    table.drawTalk.from === null,
  weight: 0.7,
  act: (table) => {
    clearNotes(table);
    const side = mover(table);
    const ply = currentGame(table.state).moves.length;
    const asked = tryOn(table, {
      kind: 'undo',
      person: personAt(table, side),
      side,
      input: { operation: 'requestUndo', ply },
      expected: 'accepted',
    });
    if (!asked) return;
    for (const other of seatedSides(table).filter((seat) => seat !== side))
      mustSend(table, personAt(table, other), {
        operation: 'approveUndo',
        ply,
      });
    const game = currentGame(table.state);
    const undone = table.plies.pop();
    table.undone.push({
      expected: present(undone, 'an undone move'),
      shown: { fen: game.fen, turn: game.turn, moves: game.moves },
    });
    table.latest = null;
    table.note = 'undone';
  },
});

const resign = defineAction<Table, [number]>({
  name: 'resign',
  enabled: running,
  weight: 0.15,
  sample: () => (rng) => [anyPick(rng) % 4],
  act: (table, seat) => {
    clearNotes(table);
    const side = chosen(seatedSides(table), seat);
    mustSend(table, personAt(table, side), { operation: 'resign' });
    table.note = 'resigned';
  },
});

function mayOffer(table: Table): readonly GameSide[] {
  return seatedSides(table).filter(
    (side) => !table.drawTalk.declined.has(personAt(table, side))
  );
}

function sayAboutDraw(table: Table, person: string, word: DrawWord): void {
  const { latest, drawTalk } = table;
  const said = tryOn(table, {
    kind: 'draw',
    person,
    side: null,
    input: { operation: word },
    expected: expectedAnswerTo(
      drawTalk,
      { person, seated: person !== WATCHER },
      word
    ),
  });
  table.latest = latest;
  if (!said) return;
  table.drawTalk = talkedAboutDraw(drawTalk, person, word);
  const { status, outcome, ...game } = currentGame(table.state);
  const { agreed } = table.drawTalk;
  const settled = seatedSides(table).every((side) =>
    agreed.includes(game[side].person)
  );
  table.drawAnswers.push({
    text: `${person} ${word}`,
    expected: settled ? 'completed draw' : 'active',
    shown: status === 'active' ? status : `${status} ${outcome}`,
  });
  table.note = word;
}

function anybodySays(table: Table, who: number, word: DrawWord): void {
  clearNotes(table);
  sayAboutDraw(table, chosen([...table.devices.keys()], who), word);
}

const agreeDraw = defineAction<Table>({
  name: 'agreeDraw',
  enabled: (table) => running(table) && mayOffer(table).length > 0,
  weight: 0.1,
  act: (table) => {
    clearNotes(table);
    const first = present(mayOffer(table)[0], 'somebody who may offer a draw');
    sayAboutDraw(table, personAt(table, first), 'offer');
    for (const side of seatedSides(table).filter((seat) => seat !== first))
      if (running(table)) sayAboutDraw(table, personAt(table, side), 'agree');
    table.note = 'agreed';
  },
});

const offerDraw = defineAction<Table, [number]>({
  name: 'offerDraw',
  enabled: running,
  weight: 0.4,
  sample: () => (rng) => [anyPick(rng)],
  act: (table, who) => anybodySays(table, who, 'offer'),
});

const answerDraw = defineAction<Table, [number, DrawWord]>({
  name: 'answerDraw',
  enabled: running,
  weight: 0.6,
  sample: () => (rng) => [anyPick(rng), anyOf(['agree', 'reject'], rng)],
  act: anybodySays,
});

const rematch = defineAction<Table, [number]>({
  name: 'rematch',
  enabled: (table) => !running(table),
  weight: 1,
  sample: () => (rng) => [1 + anyPick(rng)],
  act: (table, deal) => {
    clearNotes(table);
    agreeToRematch(table, deal);
    table.plies.length = 0;
    table.latest = null;
    table.drawTalk = NO_DRAW_TALK;
    table.tried = 0;
    table.note = 'rematch';
  },
});

export const TABLE_ACTIONS = [
  move,
  hurry,
  botMove,
  trick,
  retryMove,
  restart,
  undo,
  resign,
  agreeDraw,
  offerDraw,
  answerDraw,
  rematch,
] as const;
