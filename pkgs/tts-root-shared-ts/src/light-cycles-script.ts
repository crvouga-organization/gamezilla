export const lightCyclesBoard = {
  cycleSpace: [
    'Ride toward open space.',
    'Keep an exit lane open.',
    'Avoid narrow pockets.',
    'Pick the turn that leaves the most room.',
    'Claim space before they do.',
    'Cut them off, then fill your side tightly.',
    'Stay away from their trail.',
  ],
  cycleTurn: [
    'That wall came fast. Turn a square earlier.',
    'Give yourself room near the edges.',
    'Plan the corner before you reach it.',
    'Walls do not move. Turn early.',
  ],
  cycleTrail: [
    'Trails boxed you in. Check the far end first.',
    'Even your own trail can trap you.',
    'That gap closed. Pick the wider side next time.',
    'Do not enter a pocket without an exit.',
  ],
  cycleClash: [
    'Head to head. Give crossings more room.',
    'You both took the same square.',
    'Avoid racing them for one gap.',
  ],
  cycleRound: [
    'Round won. You kept the open space.',
    'That round is yours.',
    'Last rider standing. Nice lines.',
    'You outlasted them. Do it again.',
    'Round to you. Same plan next time.',
  ],
} as const;

export const lightCyclesMoments = {
  lightCyclesStart: [
    'Claim open space and keep an exit.',
    'Your trail is a wall. So is theirs.',
    'Last rider standing wins the round.',
    'Turn early. Never ride into a pocket.',
    'Think a turn ahead.',
    'Space is life. Claim it early.',
  ],
  lightCyclesCrowdStart: [
    'Many riders. The middle closes fast.',
    'Crowded arena. Stay near open edges.',
    'Let the others tangle. Keep your space.',
  ],
  lightCyclesWin: [
    'Match won. You owned the arena.',
    'You outrode them all.',
    'Most rounds won. Smart lines.',
    'Victory. Great space control.',
    'Last rider in the match. Well ridden.',
    'Your lines held. Match won.',
  ],
  lightCyclesLose: [
    'They outlasted you this time.',
    'Tight arena. Look for open space sooner.',
    'Not this match. Turn earlier next time.',
    'Boxed in this time. Look for exits earlier.',
    'They outlasted you. Ride again?',
  ],
  lightCyclesDraw: [
    'Dead even. Nobody pulled ahead.',
    'A draw on the grid.',
    'Level after all that riding.',
  ],
  lightCyclesIdle: [
    'Ready to roll onto the grid?',
    'Spot your first open lane out there.',
    'Look for the biggest open stretch of grid.',
    'Pick a lane with plenty of turning room.',
    'Where is the widest open space right now?',
  ],
} as const;
