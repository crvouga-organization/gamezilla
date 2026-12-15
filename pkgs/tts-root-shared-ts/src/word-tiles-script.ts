export const wordTilesBoard = {
  wordStart: [
    'First word covers the center star.',
    'The opening word scores double.',
    'Play off the center and keep good letters.',
    'A balanced rack beats one big word.',
    'Keep an easy vowel for next turn.',
  ],
  wordCross: [
    'One letter can make two words.',
    'Cross a word and score both ways.',
    'Hook a letter onto an existing word.',
    'Look for a spot that scores twice.',
    'An S on the end makes a second word.',
    'A crossing word scores twice. Find one.',
  ],
  wordParallel: [
    'Lay a word right alongside another.',
    'Short words side by side score in both directions.',
    'Two-letter words unlock parallel plays.',
    'Tuck a word next to one already down.',
  ],
  wordBonus: [
    'A bonus square is within reach.',
    'Put your best letter on the premium square.',
    'Word bonuses multiply everything.',
    'Bonuses only count the turn you cover them.',
    'Can a high letter land on that bonus?',
    'Aim for the bonus square.',
  ],
  wordBag: [
    'Too few tiles left to swap. Play them out.',
    'The bag is low. Use your awkward letters now.',
    'Plan to empty your rack soon.',
    'Which tile will be hardest to play later?',
  ],
  wordEndgame: [
    'Bag empty. Leftover tiles count against you.',
    'Go out first if you can.',
    'Play your highest leftovers now.',
    'Count your rack. Can you finish in two turns?',
  ],
  wordStall: [
    'Too many scoreless turns ends the game.',
    'Any score helps. Try a short word.',
    'Even two letters keep the game alive.',
    'Score something before the game stalls out.',
  ],
} as const;

export const wordTilesMoments = {
  wordTilesStart: [
    'Make words, find bonuses, keep a good rack.',
    'Words cross like a crossword. Score both ways.',
    'Start at the center star.',
    'Balance vowels and consonants as you go.',
    'Cover the star and keep good letters.',
    'Short words in good spots score well.',
  ],
  wordTilesCrowdStart: [
    'More players, fewer open lanes. Grab bonuses early.',
    'A crowded board. Watch what you open up.',
    'Several racks in play. Every bonus is contested.',
  ],
  wordTilesWin: [
    'Highest score. Your words added up.',
    'You won on words. Nicely built.',
    'Top score. Those crossings paid off.',
    'Good game. Your rack management showed.',
    'Best score at the table. Nice words.',
    'You found the high scoring spots.',
  ],
  wordTilesLose: [
    'They outscored you this time.',
    'Close on the board. Bonuses made the gap.',
    'Not this time. Hunt for crossings next game.',
    'They scored more this time.',
    'The tiles did not fall your way today.',
  ],
  wordTilesDraw: [
    'Exactly even. A tie on words.',
    'Same score. That is rare.',
    'Level scores. Good game.',
  ],
  wordTilesIdle: [
    'Try your letters on an open hook.',
    'Look for one letter that makes two words.',
    'No big word? A short one still scores.',
    'Which bonus square is open?',
    'Can an S hook onto a word?',
  ],
} as const;
