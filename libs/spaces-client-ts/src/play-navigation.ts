export type PlayOrigin = 'menu' | 'setup';
export type ExitAction = 'abort' | 'resign' | 'exit';

/** Modes supply facts and commands. Only this spec decides what Back can do.
 * Minimize changes space visibility only. It never sends a navigation event. */
export type PlayBoard =
  | { phase: 'setup' }
  | { phase: 'searching'; stop: () => Promise<void> }
  | { phase: 'watching'; leave: () => void }
  | { phase: 'locked' }
  | { phase: 'finished'; id: string }
  | { phase: 'playing'; id: string; action: 'exit' }
  | {
      phase: 'playing';
      id: string;
      action: 'abort' | 'resign';
      draw?: boolean;
      submit: () => Promise<boolean | void>;
    };

export type ExitPhase = 'confirming' | 'submitting' | 'accepted';

export function playNavigation(origin: PlayOrigin) {
  return {
    setup: { screen: 'setup', locked: false, back: 'menu' },
    searching: { screen: 'play', locked: false, back: 'stop', stopped: origin },
    watching: { screen: 'play', locked: false, back: 'personal' },
    locked: { screen: 'play', locked: true, back: 'stay' },
    playing: { screen: 'play', locked: true, back: 'confirming' },
    confirming: {
      screen: 'play',
      locked: true,
      back: 'cancel',
      confirm: 'submitting',
    },
    submitting: {
      screen: 'play',
      locked: true,
      back: 'stay',
      success: 'accepted',
      failure: 'confirming',
    },
    accepted: { screen: 'play', locked: true, back: 'stay', settled: origin },
    finished: { screen: 'play', locked: false, back: origin },
  } as const satisfies Record<
    PlayBoard['phase'] | ExitPhase,
    {
      screen: 'setup' | 'play';
      locked: boolean;
      back: PlayOrigin | 'personal' | 'stop' | 'stay' | 'confirming' | 'cancel';
      stopped?: PlayOrigin;
      settled?: PlayOrigin;
      confirm?: ExitPhase;
      success?: ExitPhase;
      failure?: ExitPhase;
    }
  >;
}

// A server update never carries an exit across rounds. The board may finish
// before the command returns, but both must agree before navigation.
export function reconcileExit<
  T extends { phase: ExitPhase; id: string; action: ExitAction },
>(choice: T, current: PlayBoard): T | 'discard' | null {
  if ('id' in current && current.id !== choice.id) return 'discard';
  if (
    choice.phase === 'confirming' &&
    (current.phase !== 'playing' || current.action !== choice.action)
  )
    return 'discard';
  if (
    choice.phase === 'accepted' &&
    (current.phase === 'finished' || current.phase === 'setup')
  )
    return choice;
  return null;
}
