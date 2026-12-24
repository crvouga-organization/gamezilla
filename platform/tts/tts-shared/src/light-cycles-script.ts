export const lightCyclesBoard = {
  cycleTurn: [
    'Turn a square earlier near the arena walls.',
    'Give yourself extra room along the edges.',
    'Plan each corner before reaching the border.',
  ],
  cycleTrail: [
    'Watch opposing trails before turning into lanes.',
    'Check the far exit before entering a pocket.',
    'Leave enough space to turn back out safely.',
  ],
  cycleClash: [
    'Head-on clash. Take a wider angle next time.',
    'Both riders reached the same square together.',
    'Avoid racing straight into the same narrow gap.',
  ],
  cycleRound: [
    'Round won. You controlled the open space.',
    'Last rider standing. Clean lines out there.',
    'Great round. Keep claiming open lanes early.',
  ],
} as const;

export const lightCyclesMoments = {
  lightCyclesStart: [
    'Claim open space early and protect your exit.',
    'Think one turn ahead and avoid tight pockets.',
    'Stay clear of trails and keep room to turn.',
  ],
  lightCyclesCrowdStart: [
    'Crowded grid. Keep space near open lanes.',
    'Let others tangle while you hold safe space.',
    'Watch every trail around the busy center.',
  ],
  lightCyclesWin: [
    'Match won. Great space control all around.',
    'You outrode the field with clean lines.',
    'Last rider standing. Well played.',
  ],
  lightCyclesLose: [
    'Boxed in that round. Look for exits sooner.',
    'They outlasted you this time. Ride again?',
    'Tight arena. Claim open corners earlier next time.',
  ],
  lightCyclesDraw: [
    'Dead even on the grid. A draw.',
    'Level after a tight battle. Well ridden.',
    'Even finish. Ready for a rematch?',
  ],
  lightCyclesIdle: [
    'Spot the widest open stretch before rolling out.',
    'Pick an opening lane with room to turn.',
    'Ready for the next run onto the grid?',
  ],
} as const;
