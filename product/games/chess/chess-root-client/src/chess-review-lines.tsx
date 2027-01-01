import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import {
  type CompanionMood,
  isRegretted,
  type MoveGrade,
} from '@platform/turn-game-shared/game-companion';
import type { ChessVerdict } from '@product/chess-companion-shared/game-review';
import {
  firstTold,
  pieceName,
  purposeOf,
} from '@product/chess-study-client/chess-move-words';
import { type Lines, Phrasebook } from './chess-companion-names';
import { faultTold, gainTold, ideaTold } from './chess-move-lines';
import { openingIdea } from './chess-opening-lines';

type PlainGrade = Exclude<MoveGrade, 'brilliant'>;

function plainLines(grade: PlainGrade): Lines {
  const lines: Readonly<Record<PlainGrade, () => Lines>> = {
    great: () => [
      t`A standout find. The other options were much weaker.`,
      t`Great move. That really shifts the position.`,
    ],
    best: () => [
      t`Strong find — the best move in this position.`,
      t`Clean, accurate play.`,
      t`Hard to improve on that move.`,
      t`Right on target.`,
    ],
    excellent: () => [
      t`A strong, accurate move.`,
      t`Very close to the engine's top choice.`,
      t`Well judged.`,
      t`That keeps good pressure on the board.`,
    ],
    good: () => [
      t`Steady move that keeps your position solid.`,
      t`Clean, sensible choice.`,
      t`Solid development here.`,
      t`A practical, steady move.`,
    ],
    book: () => [
      t`A well-known book move.`,
      t`Following established opening theory.`,
      t`Standard opening play on both sides.`,
    ],
    forced: () => [t`The only legal move here.`, t`No other choice available.`],
    inaccuracy: () => [
      t`Playable, though there was a bit more available.`,
      t`A little passive for this position.`,
      t`Fine, though another move pressed harder.`,
    ],
    mistake: () => [
      t`This makes the position harder to handle.`,
      t`This lets some pressure slip away.`,
    ],
    miss: () => [
      t`There was a chance to punish their slip here.`,
      t`An opportunity opened up here and slipped past.`,
    ],
    blunder: () => [
      t`This swings the position sharply.`,
      t`A major turning point.`,
    ],
  };
  return lines[grade]();
}

function swingLine(verdict: ChessVerdict): string | null {
  const { shareBefore, shareAfter } = verdict;
  if (shareBefore >= 0.65 && shareAfter < 0.45)
    return t`That lets a winning position slip away.`;
  if (shareBefore >= 0.65) return t`That gives back part of the lead.`;
  return shareBefore >= 0.45 && shareAfter < 0.35
    ? t`That turns a level game into a difficult one.`
    : null;
}

const MOOD: Readonly<Record<MoveGrade, CompanionMood>> = {
  brilliant: 'delighted',
  great: 'delighted',
  best: 'pleased',
  excellent: 'pleased',
  good: 'calm',
  book: 'calm',
  forced: 'calm',
  inaccuracy: 'curious',
  mistake: 'concerned',
  miss: 'concerned',
  blunder: 'alarmed',
};

export class ChessReviewer {
  private readonly phrases = new Phrasebook();
  private readonly viewer: ChessVerdict['side'] | null;
  private readonly named = new Set<string>();

  constructor(viewer: string | null) {
    assert.ok(
      viewer === null || typeof viewer === 'string',
      'chess reviewer viewer must be a string or null'
    );
    this.viewer = viewer === 'white' || viewer === 'black' ? viewer : null;
  }

  mood(verdict: ChessVerdict): CompanionMood {
    if (isRegretted(verdict.grade) && this.theirs(verdict)) return 'surprised';
    return MOOD[verdict.grade];
  }

  comment(verdict: ChessVerdict, showLine = true): string {
    if (isRegretted(verdict.grade)) return this.slip(verdict, showLine);
    return verdict.grade === 'brilliant'
      ? this.brilliant(verdict)
      : this.praise(verdict, verdict.grade);
  }

  private theirs(verdict: ChessVerdict): boolean {
    return this.viewer !== null && verdict.side !== this.viewer;
  }

  private cost(verdict: ChessVerdict): string {
    const fault = firstTold(verdict.faults, faultTold);
    if (fault !== null) return this.phrases.say(fault.topic, fault.lines);
    if (verdict.grade === 'miss') return this.plain('miss');
    return swingLine(verdict) ?? this.plain(verdict.grade);
  }

  private plain(grade: MoveGrade): string {
    return grade === 'brilliant'
      ? ''
      : this.phrases.say(grade, plainLines(grade));
  }

  private finish(verdict: ChessVerdict, line: string): string {
    const cost = this.cost(verdict);
    if (verdict.faults[0]?.kind === 'missed mate')
      return t`${cost} One finish was ${line}.`;
    const example = t`${cost} One finish is ${line}.`;
    if (this.theirs(verdict) || !verdict.better) return example;
    const defense = t`${example} ${verdict.better.san} was stronger.`;
    return defense.length <= 130 ? defense : example;
  }

  private slip(verdict: ChessVerdict, showLine: boolean): string {
    if (showLine && verdict.mateLine)
      return this.finish(verdict, verdict.mateLine);
    const cost = this.cost(verdict);
    if (this.theirs(verdict)) {
      const chance = this.phrases.say('chance', [
        t`That's your chance.`,
        t`Something to use here.`,
        t`Good news for you.`,
      ]);
      return `${cost} ${chance}`;
    }
    if (verdict.better === null) return cost;
    const move = verdict.better.san;
    const better = this.phrases.say('better', [
      t`${move} was stronger.`,
      t`${move} was the one to find.`,
      t`Better was ${move}.`,
    ]);
    const reason = purposeOf(verdict.better.merits);
    const explained =
      reason.length > 0
        ? `${cost} ${move} was stronger: ${reason[0]?.toLowerCase() ?? ''}${reason.slice(1)}`
        : `${cost} ${better}`;
    return explained.length <= 130 ? explained : `${cost} ${better}`;
  }

  private brilliant(verdict: ChessVerdict): string {
    const given = firstTold(verdict.merits, (fact) =>
      fact.kind === 'sacrifices' ? pieceName(fact.piece) : null
    );
    return given === null
      ? t`Brilliant sacrifice — a very sharp move to spot.`
      : t`Brilliant! Giving up the ${given} pays off cleanly.`;
  }

  private opening(verdict: ChessVerdict): string | null {
    const name = verdict.opening;
    if (name === null || this.named.has(name)) return null;
    this.named.add(name);
    const idea = openingIdea(name);
    const code = verdict.eco;
    if (!code) return idea;
    const explanation = idea ?? name;
    return t`${code} · ${explanation}`;
  }

  private praise(verdict: ChessVerdict, grade: PlainGrade): string {
    const opening = this.opening(verdict);
    if (opening !== null) return opening;
    const gain = verdict.retakes ? null : firstTold(verdict.merits, gainTold);
    if (gain !== null) return this.phrases.say(gain.topic, gain.lines);
    if (verdict.retakes)
      return this.phrases.say('takes back', [
        t`Takes back.`,
        t`The natural reply: take back.`,
        t`And takes back.`,
      ]);
    if (grade === 'great' || grade === 'forced') return this.plain(grade);
    const idea = firstTold(verdict.merits, ideaTold);
    return idea === null
      ? this.plain(grade)
      : this.phrases.say(idea.topic, idea.lines);
  }
}
