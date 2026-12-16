export const heartsBoard = {
  heartsRisk: [
    'Points in this trick. Stay under if possible.',
    'Expensive trick here. Play low if you can.',
    'Duck this trick and let someone else take it.',
  ],
  heartsBroken: [
    'Hearts are broken. Keep track of low ones.',
    'Hearts can lead now. Watch who collects points.',
    'Count the remaining hearts carefully from here.',
  ],
  heartsVoid: [
    'Someone ran out of a suit. Remember that.',
    'A void lets them dump high points freely.',
    'Note who is void before leading that suit.',
  ],
} as const;

export const heartsMoments = {
  heartsStart: [
    'Lowest score wins. Avoid hearts and the queen.',
    'Pass risky high cards and keep low exits.',
    'Track the queen of spades and play light.',
  ],
  heartsWin: [
    'Lowest score at the table. Smooth ducking.',
    'Great card sense. You avoided the danger cleanly.',
    'Clean game from start to finish. Well played.',
  ],
  heartsLose: [
    'The points piled up quickly this round.',
    'One trick can swing Hearts. Check the review.',
    'Tough deal. Ready for another hand?',
  ],
  heartsDraw: [
    'Tied for the lowest score. Even finish.',
    'Level at the top. A shared result.',
    'Close scores across the table. Good hand.',
  ],
  heartsIdle: [
    'See which card keeps you safely under.',
    'Track how many hearts are still out.',
    'Keep an eye on where the queen sits.',
  ],
} as const;
