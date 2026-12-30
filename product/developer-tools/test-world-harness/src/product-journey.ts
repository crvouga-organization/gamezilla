import { parse } from 'yaml';
import { isJsonRecord } from './json-shapes';

export const offlineWorkerSource =
  'product/app-shell/app-shell-vite-server/src/offline-worker.js';

export const productRouteFeatures = {
  'Export, expiry and permanent account deletion':
    'product/app-shell/specs/account-closure.feature',
  'Solve a first puzzle and deliberately move on':
    'product/app-shell/specs/changing-places.feature',
  'A guest starts multiplayer search':
    'product/app-shell/specs/changing-places.feature',
  'Google sign-in preserves the profile':
    'product/app-shell/specs/changing-places.feature',
  'Signing out affects this device':
    'product/app-shell/specs/changing-places.feature',
  'A bug report that cannot be sent yet still reaches the team':
    'product/app-shell/specs/interruption-return.feature',
  'Opening offline and updating keep an app to return to':
    'product/app-shell/specs/interruption-return.feature',
  "Signing out everywhere clears this device's current identity":
    'product/app-shell/specs/manage.feature',
  'A refused profile edit can be corrected':
    'product/app-shell/specs/manage.feature',
  'Device preferences survive closing the app':
    'product/app-shell/specs/manage.feature',
  'Host, share, rename and stop a space':
    'product/app-shell/specs/manage.feature',
  'Subscription credit pays before an expired card':
    'product/app-shell/specs/subscription-return.feature',
  'Hosting stays free during an optional subscription trial':
    'product/app-shell/specs/subscription-return.feature',
  'Cancellation keeps access through the period and grace':
    'product/app-shell/specs/subscription-return.feature',
  'The User Observatory shows who is online':
    'product/developer-tools/specs/model-administration.feature',
  'Puzzle import refuses a silent failure':
    'product/developer-tools/specs/model-administration.feature',
  'A complete general match hands into chess play':
    'product/developer-tools/specs/model-boards.feature',
  'Board gestures, promotion and personal marks stay on their board':
    'product/developer-tools/specs/model-boards.feature',
  'Independent notes preserve offline writing and deletion':
    'product/developer-tools/specs/model-examples.feature',
  'Independent room ownership connects to its timed match':
    'product/developer-tools/specs/model-examples.feature',
  'Maintenance interruption, recovery and retirement stay explicit':
    'product/developer-tools/specs/model-examples.feature',
  'Test worlds and checkpoints keep independent devices':
    'product/developer-tools/specs/model-tools.feature',
  'A notebook copy waits for its own answer':
    'product/developer-tools/specs/model-tools.feature',
  'A release refusal cannot be cleared by old evidence':
    'product/developer-tools/specs/model-tools.feature',
  'Explore the whole product':
    'product/developer-tools/specs/model-tour.feature',
  'A multiplayer draw offer does not freeze play':
    'product/app-shell/specs/multiplayer-return.feature',
  'Offering the multiplayer draw back accepts it':
    'product/app-shell/specs/multiplayer-return.feature',
  'Multiplayer search, game and rematch form one journey':
    'product/app-shell/specs/multiplayer-return.feature',
  'Returning to multiplayer sees the completed outcome':
    'product/app-shell/specs/multiplayer-return.feature',
  'Returning to a puzzle observes the saved wrong-move result':
    'product/app-shell/specs/puzzle-return.feature',
  'Hints, wrong moves and review keep one attempt':
    'product/app-shell/specs/puzzle-return.feature',
  'A guest keeps solving without signing in':
    'product/app-shell/specs/puzzle-return.feature',
  'A watched board catches up then its space stops':
    'product/app-shell/specs/puzzle-return.feature',
  'Preview and save a puzzle feed then keep playing':
    'product/app-shell/specs/puzzle-return.feature',
  'A shared puzzle opens in practice without another rated start':
    'product/app-shell/specs/puzzle-return.feature',
  'Puzzle results remain reviewable':
    'product/app-shell/specs/puzzle-return.feature',
  "A Game Session draw refusal needs the sender's next move":
    'product/app-shell/specs/session-return.feature',
  'A Game Session clock needs mating material for a win':
    'product/app-shell/specs/session-return.feature',
  'A Game Session with a bot uses the same readiness and play flow':
    'product/app-shell/specs/session-return.feature',
  'An invited participant agrees to the current Game Session':
    'product/app-shell/specs/session-return.feature',
  'An early away claim cannot steal a Game Session':
    'product/app-shell/specs/session-return.feature',
  'An incoming friendship becomes discoverable and can be removed':
    'product/app-shell/specs/social-return.feature',
  'Inbox outcomes do not revive ended requests':
    'product/app-shell/specs/social-return.feature',
  'Opening the app lands on Spaces':
    'product/app-shell/specs/app-shell.feature',
  'Joining an open space keeps leaving available':
    'product/journeys/specs/join-and-offline.feature',
  'A left space can be joined again while open':
    'product/journeys/specs/join-and-offline.feature',
  'A stopped space link cannot restart its game':
    'product/journeys/specs/join-and-offline.feature',
} as const;
export type DrivenRoute = keyof typeof productRouteFeatures;

type State = {
  readonly id: string;
  readonly type?: string;
  readonly initial?: string;
  readonly states?: Record<string, State>;
  readonly on?: Record<string, { target: string }>;
  readonly meta?: { source?: string[] };
};
type Journey = { events: string[]; endsIn: string[]; gherkin: string[] };

const MAX_STATES = 100_000;
function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

function isJourney(value: unknown): value is Journey {
  return (
    isJsonRecord(value) &&
    strings(value['events']) &&
    strings(value['endsIn']) &&
    strings(value['gherkin'])
  );
}

function readJourneys(source: string) {
  const data: unknown = parse(source);
  if (!isJsonRecord(data) || !isJsonRecord(data['journeys']))
    throw new Error('Expected product journeys');
  const journeys = new Map<string, Journey>();
  for (const [name, value] of Object.entries(data['journeys'])) {
    if (!isJourney(value)) throw new Error('Invalid product journey ' + name);
    journeys.set(name, value);
  }
  return journeys;
}

function validEdges(on: unknown) {
  if (on === undefined) return true;
  return (
    isJsonRecord(on) &&
    Object.values(on).every(
      (v) => isJsonRecord(v) && typeof v['target'] === 'string'
    )
  );
}

function validSource(meta: unknown) {
  return (
    meta === undefined ||
    (isJsonRecord(meta) &&
      (meta['source'] === undefined || strings(meta['source'])))
  );
}

function stateFields(node: Readonly<Record<string, unknown>>) {
  return (
    typeof node['id'] === 'string' &&
    node['id'].length > 0 &&
    (node['initial'] === undefined || typeof node['initial'] === 'string') &&
    (node['type'] === undefined || typeof node['type'] === 'string') &&
    validEdges(node['on']) &&
    validSource(node['meta'])
  );
}

function isMachine(value: unknown): value is State {
  const pending = [value];
  for (let i = 0; i < MAX_STATES; i++) {
    const node = pending.pop();
    if (!isJsonRecord(node) || !stateFields(node)) return false;
    const children = node['states'];
    if (children !== undefined) {
      if (!isJsonRecord(children)) return false;
      pending.push(...Object.values(children));
    }
    if (!pending.length) return true;
  }
  return false;
}

function enter(node: State): State[] {
  const pending = [node];
  const active: State[] = [];
  for (let i = 0; i < MAX_STATES; i++) {
    const state = pending.pop();
    if (!state) return active;
    if (!state.states) active.push(state);
    else if (state.type === 'parallel')
      pending.push(...Object.values(state.states).reverse());
    else {
      const start = state.initial && state.states[state.initial];
      if (!start) throw new Error(`Missing initial state in ${state.id}`);
      pending.push(start);
    }
  }
  throw new Error('Exceeded the product state traversal limit');
}

function headingId(line: string): string {
  return line
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

type PathOf = (state: State) => State[];
function transitions(
  active: State[],
  event: string,
  path: PathOf,
  states: ReadonlyMap<string, State>
) {
  const changes = new Map<State, State>();
  for (const leaf of active) {
    const handler = path(leaf).find((s) => s.on?.[event]);
    const target = handler?.on?.[event]?.target;
    const next = target && states.get(target.slice(1));
    if (handler && next) changes.set(handler, next);
  }
  return changes;
}

type Graph = { root: State; path: PathOf; states: ReadonlyMap<string, State> };
type Step = { event: string; targets: string[] };
function replay(
  name: string,
  route: Journey,
  { root, path, states }: Graph,
  steps?: Step[]
) {
  const problems: string[] = [];
  let active = enter(root);
  for (const [i, event] of route.events.entries()) {
    const changes = transitions(active, event, path, states);
    steps?.push({
      event,
      targets: [...changes.values()].map((next) => next.id),
    });
    if (!changes.size)
      problems.push(
        `${name} event ${i + 1} "${event}" ignored in ${active.map((s) => s.id).join(', ')}`
      );
    for (const [from, to] of changes) {
      const dest = path(to);
      const branch = path(from).find((s) => dest.includes(s));
      if (!branch) throw new Error('Unrelated product regions');
      active = active.filter((leaf) => !path(leaf).includes(branch));
      active.push(...enter(to));
    }
  }
  const reached = new Set(active.flatMap(path).map((s) => s.id));
  for (const end of route.endsIn)
    if (!reached.has(end)) problems.push(`${name} did not reach ${end}`);
  return problems;
}

function graphOf(
  machine: string,
  source?: (owner: string, ref: string) => void
): Graph {
  const states = new Map<string, State>();
  const paths = new Map<State, State[]>();
  const root: unknown = parse(machine);
  if (!isMachine(root)) throw new Error('Invalid product state machine');
  const pending: { node: State; parents: State[] }[] = [
    { node: root, parents: [] },
  ];
  for (let i = 0; i < MAX_STATES; i++) {
    const current = pending.pop();
    if (!current) break;
    const { node, parents } = current;
    if (states.has(node.id)) throw new Error(`Duplicate state ${node.id}`);
    states.set(node.id, node);
    const lineage = [node, ...parents];
    paths.set(node, lineage);
    for (const ref of node.meta?.source ?? []) source?.(node.id, ref);
    for (const child of Object.values(node.states ?? {}))
      pending.push({ node: child, parents: lineage });
  }
  if (pending.length)
    throw new Error('Exceeded the product state traversal limit');
  function path(node: State): State[] {
    const lineage = paths.get(node);
    if (!lineage) throw new Error(`Unindexed state ${node.id}`);
    return lineage;
  }
  return { root, path, states };
}

function routeRevision(machine: string, routes: string) {
  return new Bun.CryptoHasher('sha256')
    .update(machine)
    .update('\0')
    .update(routes)
    .digest('hex');
}

export function requiredRoutes(machine: string, routes: string) {
  const version = routeRevision(machine, routes);
  const drivers = new Map<string, string>(Object.entries(productRouteFeatures));
  return [...readJourneys(routes)].map(([name, route]) => {
    const feature = drivers.get(name);
    const linked = route.gherkin.some((ref) => ref.split('#')[0] === feature);
    return {
      name,
      feature: linked ? feature : undefined,
      caseId: version + '/' + name,
    };
  });
}

export function productTrace(machine: string, routes: string, name: string) {
  const journeys = readJourneys(routes);
  const route = journeys.get(name);
  if (!route) throw new Error('Unknown product journey ' + name);
  const steps: Step[] = [];
  const problems = replay(name, route, graphOf(machine), steps);
  if (problems.length) throw new Error(problems.join('\n'));
  return {
    steps,
    endsIn: route.endsIn,
    caseId: routeRevision(machine, routes) + '/' + name,
  };
}

function validateTargets(
  states: ReadonlyMap<string, State>,
  problems: string[]
) {
  for (const state of states.values())
    for (const edge of Object.values(state.on ?? {})) {
      if (!edge.target.startsWith('#') || !states.has(edge.target.slice(1)))
        problems.push(`${state.id} invalid target ${edge.target}`);
    }
}

export function routeProblems(
  machine: string,
  routes: string,
  files: ReadonlyMap<string, string>,
  drivers: Readonly<Record<string, string>> = {}
): string[] {
  const problems: string[] = [];
  const anchors = new Map<string, Set<string>>();
  function source(owner: string, ref: string) {
    const [path, heading] = ref.split('#');
    const text = path && files.get(path);
    if (!path || !text) {
      problems.push(`${owner} missing source ${ref}`);
      return;
    }
    if (!heading) return;
    if (!anchors.has(path))
      anchors.set(
        path,
        new Set(
          text
            .split('\n')
            .map((line) => line.trim())
            .filter((line) =>
              /^(?:#+ |(?:Rule|Scenario(?: Outline)?|Feature): )/.test(line)
            )
            .map(headingId)
        )
      );
    if (!anchors.get(path)?.has(heading))
      problems.push(`${owner} missing heading ${ref}`);
  }
  const { root, path, states } = graphOf(machine, source);
  validateTargets(states, problems);
  const journeys = readJourneys(routes);
  for (const [name, feature] of Object.entries(drivers)) {
    if (
      !journeys.get(name)?.gherkin.some((ref) => ref.split('#')[0] === feature)
    )
      problems.push(
        `${name} has no route referencing its driver feature ${feature}`
      );
  }
  if (!journeys.size) problems.push('No product routes');
  for (const [name, route] of journeys) {
    for (const ref of route.gherkin) source(name, ref);
    if (!route.endsIn.length || !route.gherkin.length)
      problems.push(`${name} missing destination or reference`);
    problems.push(...replay(name, route, { root, path, states }));
  }
  return problems;
}
