import {
  launchPlay,
  type PlayBoard,
  type PlayState,
  playSpec,
  transition,
} from '../src/play-navigation';

// Render command edges directly. For board updates show common paths only.
// Every state can also receive a replacement board from the server.
const labels: Record<PlayState['phase'], string> = {
  menu: 'Game menu',
  launching: 'Quick launch',
  setup: 'Setup',
  searching: 'Searching',
  stopping: 'Stopping search',
  stopped: 'Waiting for search to clear',
  playing: 'Playing',
  watching: 'Spectating',
  locked: 'Waiting for controls',
  confirming: 'Confirm exit',
  submitting: 'Sending command',
  accepted: 'Waiting for game end',
  finished: 'Finished',
};

export function playDiagram(): string {
  const lines = ['flowchart TD'];
  const edge = (from: string, event: string, to: string) =>
    lines.push('    ' + from + ' -->|' + event + '| ' + to);
  for (const [name, label] of Object.entries(labels))
    lines.push('    ' + name + '["' + label + '"]');
  lines.push('    origin{"Launch origin"}');
  addCommandEdges(edge);
  addBoardEdges(edge);
  return lines.join('\n');
}

type Edge = (from: string, label: string, to: string) => void;
function addCommandEdges(edge: Edge) {
  for (const [from, rule] of Object.entries(playSpec)) {
    const grouped = new Map<string, string[]>();
    for (const [event, target] of Object.entries(rule.on)) {
      const to =
        target === 'return'
          ? 'origin'
          : target === 'personal'
            ? 'menu'
            : target;
      grouped.set(to, [...(grouped.get(to) ?? []), event]);
    }
    for (const [to, events] of grouped) edge(from, events.join(' / '), to);
    if (rule.sync === 'ignore') continue;
    const ends = Object.entries(rule.sync)
      .filter(([, target]) => target === 'return')
      .map(([phase]) => phase);
    if (ends.length) edge(from, 'board reports ' + ends.join(' or '), 'origin');
  }
}

function addBoardEdges(edge: Edge) {
  const board: PlayBoard = {
    phase: 'playing',
    id: 'round',
    action: 'resign',
    submit: async () => true,
  };
  const sync = (state: PlayState, update: PlayBoard, event: string) => {
    const next = transition(state, { type: 'sync', board: update }).state;
    edge(state.phase, event, next.phase);
    return next;
  };
  for (const launch of ['quickPlay', 'configure'] as const) {
    const start = launchPlay(launch);
    const searching = sync(
      start,
      { phase: 'searching', stop: async () => {} },
      'find opponent'
    );
    const live = sync(start, board, 'start');
    const over = transition(live, {
      type: 'sync',
      board: { phase: 'finished', id: 'round' },
    }).state;
    edge('origin', launch, transition(over, { type: 'back' }).state.phase);
    if (launch === 'configure') {
      sync(start, { phase: 'watching', leave: () => {} }, 'watch');
      sync(live, { phase: 'finished', id: 'round' }, 'game ends');
      const waiting = sync(live, { phase: 'locked' }, 'controls unavailable');
      sync(waiting, board, 'ready');
      sync(searching, board, 'matched');
      sync(
        transition(searching, { type: 'back' }).state,
        board,
        'match wins race'
      );
    }
  }
}

if (import.meta.main) process.stdout.write(playDiagram() + '\n');
