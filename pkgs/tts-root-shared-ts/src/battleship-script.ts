export const battleshipBoard = {
  fleetSearch: [
    'Search on a checkerboard. Every ship crosses it.',
    'Aim where the most ships could still fit.',
    'Open water hides ships. Tight gaps rarely do.',
    'Spread your shots out while you hunt.',
    'Misses tell you where ships cannot be.',
    'The middle fits more ships than the edges.',
    'Big empty areas are the best targets.',
  ],
  fleetHit: [
    'Ooh, a hit, try the squares right beside it.',
    'Nice hit, time to track down the rest.',
    'Got a hit, which way does that ship run?',
    'Check the neighbors around that hit.',
    'Stay with that ship until it goes down.',
    'Direct hit, let us finish this ship off.',
  ],
  fleetLine: [
    'Two in a row, keep going down that line.',
    'You found its direction, follow it along.',
    'Try checking both ends of that line.',
    'If one end misses, flip to the other side.',
    'Almost got it, stay right on that line.',
  ],
  fleetSunk: [
    'Splash, ship down, back to open water.',
    'One ship down, which sizes are still hiding?',
    'Down it goes, watch for any nearby stray hits.',
    'Nice sink, now on to the next one.',
    'Small ships are fading, spread your shots wider.',
    'That ship is sunk, back to the checkerboard.',
  ],
} as const;

export const battleshipMoments = {
  battleshipStart: [
    'Let us go hunting, then finish what you hit.',
    'Let us find their fleet before they find ours.',
    'Start nice and wide, every ship spans two squares.',
    'All ships ready, try spreading out your opening shots.',
    'A checkerboard pattern catches every ship eventually.',
    'Smooth sailing, let us track down their fleet.',
  ],
  battleshipWin: [
    'Whole fleet down, that was some sharp searching.',
    'Last ship sunk, your hunt really paid off.',
    'You tracked down every ship first, nice work.',
    'Clear seas ahead, really fun game.',
    'Every ship found, super clean hunting.',
    'You cleared the whole ocean first, nicely done.',
  ],
  battleshipLose: [
    'They found your fleet first. Close race?',
    'Your ships are down. The next search is fresh.',
    'Sunk this time. Your fleet held on long.',
    'They got there first. Your search was close.',
    'Hard luck. Their shots fell well this time.',
  ],
  battleshipIdle: [
    'Where could the longest ship still fit?',
    'Pick the square with the most room around it.',
    'Any loose hits left to finish?',
    'Which open area could hold a ship?',
    'Follow up on any unsunk hits.',
  ],
} as const;
