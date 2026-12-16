import {
  launchPlay,
  type PlayBoard,
  type PlayState,
  playMachine,
  type playSpec,
  transition,
} from '../src/play-navigation';

const labels: Record<keyof typeof playSpec, string> = {
  menu: 'Game menu',
  returning: 'Launch origin',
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
  addCommandEdges(edge);
  addBoardEdges(edge);
  return lines.join('\n');
}

type Edge = (from: string, label: string, to: string) => void;
function addCommandEdges(edge: Edge) {
  for (const [from, node] of Object.entries(playMachine.states)) {
    addNodeEdges(edge, from, node);
    for (const t of node.always ?? []) {
      const to = t.target?.[0]?.key;
      if (to)
        edge(from, typeof t.guard === 'string' ? t.guard : 'otherwise', to);
    }
  }
}

function addNodeEdges(
  edge: Edge,
  from: string,
  node: (typeof playMachine.states)[string]
) {
  const grouped = new Map<string, string[]>();
  for (const [event, transitions] of node.transitions) {
    for (const t of transitions) {
      const to = t.target?.[0]?.key;
      if (!to) continue;
      const label =
        typeof t.guard === 'string' ? event + ' / ' + t.guard : event;
      grouped.set(to, [...(grouped.get(to) ?? []), label]);
    }
  }
  for (const [to, events] of grouped) edge(from, events.join(' or '), to);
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
    edge(String(state.value), event, String(next.value));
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
