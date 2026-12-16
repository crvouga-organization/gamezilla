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
    'Good to see you. Take your time and enjoy this.',
    "Fresh board. Let's see how this unfolds.",
    "Settle in. I'll chime in when it helps.",
    "Ready when you are. Let's have a good game.",
    'All set. Take a calm look at the board.',
  ],
  win: [
    'Nice win. Everything came together cleanly there.',
    'Well played. You handled that game smoothly.',
    'Great win. Your plan paid off nicely.',
    'Clean finish. You earned that victory.',
    'Well done. That was a solid win.',
  ],
  winEasy: [
    'You handled that smoothly. Ready for medium next?',
    'Comfortable win. Want to step up the level?',
    'That felt effortless. Medium might be a fun test.',
  ],
  winHard: [
    'You beat the hard bot. Really impressive play.',
    'Taking down hard mode takes focus. Well earned.',
    'Strong win against a tough opponent.',
  ],
  lose: [
    "Good effort. Let's look back at the key moment.",
    "Tough round. There's a helpful lesson in the review.",
    "Not this time. We'll pick up something useful in review.",
    'Hard-fought match. Ready for another when you are.',
    'Shake it off. Every tough match sharpens your eye.',
  ],
  loseHard: [
    'Hard mode puts up a fight. Getting closer.',
    'You hung right in there against hard mode.',
    'Tough battle against hard. Great practice for next time.',
  ],
  draw: [
    'A fair draw. Both sides held steady.',
    'Well defended. Neither side gave an inch.',
    'All square at the end. Solid match.',
  ],
  finish: [
    'Good game. Thanks for playing.',
    "That's a wrap on this match.",
    'Clean finish. Hope you enjoyed that one.',
  ],
  timeout: [
    'The clock ran out on that one.',
    'Time slipped away right at the end.',
    'Out of time this round. Plenty more ahead.',
  ],
  botIdle: [
    'No rush. Take your time with the position.',
    'Take a breath and scan the whole board.',
    'Compare two candidates before you decide.',
    'Need a hand? The hint button is right there.',
    'Think through how they might answer first.',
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
