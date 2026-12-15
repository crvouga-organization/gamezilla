import {
  chessHints,
  chessMerits,
  chessMoments,
  chessPlans,
  chessSlips,
  chessThreats,
} from './chess-script';
import { normalizeTextForTts } from './normalize-text-for-tts';
import { practiceScript } from './practice-script';
import { reflectionScript } from './reflection-script';
import { tableMoments, tableScript } from './table-script';

export const sessionScript = {
  start: [
    'Alright, fresh board, have fun with this one.',
    'Here we go, take your time and enjoy it.',
    'All yours, I will chime in when it helps.',
    'Settle in and have fun with this game.',
    'Ready when you are, let us see how this unfolds.',
  ],
  win: [
    'Nice win, that was a fun one to watch.',
    'Well played, you earned that one nicely.',
    'That is a win, smooth play all around.',
    'Good game, your plan came together nicely.',
    'Hey, nicely done, that one is all yours.',
  ],
  winEasy: [
    'Easy level felt smooth, maybe try medium next.',
    'You handled that one easily, want a tougher bot?',
    'Looking comfortable at this level, ready to step up?',
  ],
  winHard: [
    'You beat the hard bot, seriously nice play.',
    'Taking down the hard level, that was awesome.',
    'Hard mode and you still pulled it off, nice.',
  ],
  lose: [
    'Good effort, the review is ready whenever you want.',
    'Not this round, want to jump into another one?',
    'Tough one, there is always something fun to learn.',
    'Shake it off, the next game starts fresh.',
    'Close fight, you will get the next one.',
  ],
  loseHard: [
    'The hard bot puts up a fight, getting closer.',
    'Hard level is spicy, you hung right in there.',
    'Tough match against hard, those games teach the most.',
  ],
  draw: [
    'A draw, you two were evenly matched.',
    'Nobody blinked, all square at the finish.',
    'Dead even at the end, solid game.',
  ],
  finish: [
    'And that is a wrap on this game.',
    'All done, hope that was a fun one.',
    'That brings us right to the finish.',
  ],
  timeout: [
    'Ah, the clock ran out on that one.',
    'Time slipped away right at the end.',
    'The clock got this one, plenty of games ahead.',
  ],
  botIdle: [
    'No rush at all, take your time.',
    'Take it easy and look over the whole board.',
    'Curious what your opponent might be cooking up?',
    'Try comparing two ideas before you pick one.',
    'Want a little nudge? The hint button is here.',
  ],
} as const;

export const companionScript = {
  ...sessionScript,
  ...chessMoments,
  ...chessMerits,
  ...chessThreats,
  ...chessSlips,
  ...chessPlans,
  ...chessHints,
  ...tableMoments,
  ...tableScript,
  ...practiceScript,
  ...reflectionScript,
} as const;

export type ResponseGroup = keyof typeof companionScript;

export function companionRecordings() {
  const banks = Object.values(companionScript);
  const first = banks.map(([line]) => line);
  return new Set([...first, ...banks.flat()].map(normalizeTextForTts));
}
