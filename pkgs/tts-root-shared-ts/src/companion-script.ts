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
    'Good luck. Have fun.',
    'Here we go.',
    'Your game. I will chime in when it matters.',
    'Take your time and enjoy it.',
    'Play your game. I am watching.',
  ],
  win: [
    'You won. Well played.',
    'That is a win. Good game.',
    'Victory. Your choices paid off.',
    'Good game. That one is yours.',
    'Win. Nicely done.',
  ],
  winEasy: [
    'Easy level handled. Ready for medium?',
    'Won on easy. Try a tougher bot next.',
    'That level looks comfortable now.',
  ],
  winHard: [
    'You beat the hard bot. Serious play.',
    'A win on hard. That takes real skill.',
    'Hard level, and you won it.',
  ],
  lose: [
    'Good effort. The review is ready when you are.',
    'Not this time. Want another go?',
    'Every loss shows you something.',
    'Shake it off. Next game is fresh.',
    'Tough one. You will get the next.',
  ],
  loseHard: [
    'The hard bot is tough. You will get there.',
    'Hard level bites back. Keep at it.',
    'Close fights against hard teach the most.',
  ],
  draw: [
    'A draw. Evenly matched.',
    'Nobody broke through. A draw.',
    'All square at the end.',
  ],
  finish: ['Game over.', 'That is the game.', 'And that is the finish.'],
  timeout: [
    'Out of time.',
    'The clock decided that one.',
    'Time ran out. Watch the clock next game.',
  ],
  botIdle: [
    'Take your time.',
    'No rush. Look at the whole board.',
    'What is your opponent planning?',
    'Compare two options before you choose.',
    'Need a hint? Just ask.',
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
