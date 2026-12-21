// @io-wall-ok network

import { Button, Card, Input } from '@heroui/react';
import type { Library, Manifest } from '@pkgs/experience-harness-ts/contracts';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge, Choice, clock, media, Switcher } from './controls';
import { CostReport } from './cost-report';
import { Changes, Coverage } from './coverage';
import { Guide } from './guide';
import { linkedRecording, linkView } from './links';
import { Player } from './player';
import { Screens } from './screen-coverage';
import './styles.css';

const views: Record<string, string> = {
  library: 'Library',
  screens: 'Screens',
  gallery: 'States',
  coverage: 'Coverage',
  compare: 'Compare',
  notes: 'Feedback',
  cost: 'Cost & SLOs',
};
function facets(m: Manifest) {
  const s = m.scenario;
  return {
    feature: s.features,
    walkthrough: [s.title],
    actors: [String(s.actors.length)],
    role: s.actors.map((a) => a.role),
    device: [s.device],
    theme: [s.theme],
    version: [m.version.revision],
    status: [m.status],
    route: s.routes,
    state: s.states,
  };
}
type Props = { lib: Library; refresh: () => void };
function initialView() {
  if (location.hash === '#screens') return 'screens';
  if (location.hash === '#compare') return 'compare';
  if (location.hash === '#cost') return 'cost';
  return 'library';
}
function useDashboard({ lib, refresh }: Props) {
  const [view, setView] = useState(initialView);
  const [query, setQuery] = useState('');
  const [filters, filter] = useState<Record<string, string>>({});
  const [selection, choose] = useState<{
    run: string;
    at: number;
    actor: string;
  } | null>(() => linkedRecording(lib));
  useEffect(() => {
    const follow = () => choose(linkedRecording(lib));
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [lib]);
  const [limit, expand] = useState(36);
  const [history, showHistory] = useState(false);
  function watch(m: Manifest, at = 0, actor = 'all') {
    choose({ run: m.run, at, actor });
    scrollTo(0, 0);
  }
  const selected = lib.runs.find((m) => m.run === selection?.run);
  function closeRecording() {
    if (location.hash.startsWith('#watch?'))
      window.history.replaceState(null, '', location.pathname);
    choose(null);
  }
  function navigate(v: string) {
    setView(v);
    setQuery('');
    filter({});
    expand(36);
    closeRecording();
    linkView(v);
  }
  return {
    lib,
    refresh,
    view,
    query,
    setQuery,
    filters,
    filter,
    selection,
    choose,
    closeRecording,
    limit,
    expand,
    history,
    showHistory,
    watch,
    selected,
    navigate,
  };
}
type Workspace = ReturnType<typeof useDashboard>;
function catalogueFor({ lib, history, view }: Workspace) {
  const finished = lib.runs.filter((m) => m.status !== 'running');
  const running = lib.runs.filter((m) => m.status === 'running');
  const latest = finished.filter(
    (m, i) => finished.findIndex((o) => o.scenario.id === m.scenario.id) === i
  );
  const catalogue =
    history || view === 'compare'
      ? lib.runs
      : [...latest].sort(
          (a, b) =>
            Number(b.scenario.id === 'full') - Number(a.scenario.id === 'full')
        );
  const rows = lib.coverage;
  const overview = rows.filter(
    (c) => !['missing', 'unsupported', 'discovered'].includes(c.status)
  );
  const notes = (m: Manifest) =>
    lib.feedback.filter((f) => f.run === m.run && f.status !== 'comment');
  const status = (m: Manifest) =>
    lib.runs.find((o) => o.scenario.id === m.scenario.id) === m
      ? (overview.find((row) => row.id === m.scenario.id)?.status ?? m.status)
      : m.status;
  function fields(m: Manifest): Record<string, string[]> {
    return {
      ...facets(m),
      status: [status(m), notes(m).at(-1)?.status ?? 'unreviewed'],
      route: [
        ...m.scenario.routes,
        ...m.timeline.flatMap((s) => s.shots.map((c) => c.route)),
      ],
      state:
        view === 'gallery'
          ? m.timeline.map((s) => s.id)
          : [...m.scenario.states, ...m.timeline.map((s) => s.id)],
    };
  }
  return { catalogue, notes, status, latest, running, overview, rows, fields };
}
function gallery(
  filtered: Manifest[],
  filters: Workspace['filters'],
  matches: (s: string) => boolean
) {
  return filtered.flatMap((m) => {
    const participants = new Map(m.scenario.actors.map((a) => [a.id, a]));
    return m.timeline.flatMap((s) =>
      s.shots.flatMap((c) => {
        const who = participants.get(c.actor);
        if (
          (filters['role'] && filters['role'] !== who?.role) ||
          (filters['route'] && !routeMatches(filters['route'], c.route)) ||
          (filters['state'] && s.id !== filters['state'])
        )
          return [];
        const text = [
          m.scenario.title,
          who?.name,
          who?.role,
          s.chapter,
          s.id,
          s.action,
          c.route,
          c.expected,
          c.observed,
        ].join(' ');
        return matches(text) ? [{ m, s, c, who }] : [];
      })
    );
  });
}
function libraryTotals(data: ReturnType<typeof catalogueFor>) {
  const { overview, rows } = data;
  const completed = data.latest
    .filter((m) => overview.some((row) => row.id === m.scenario.id))
    .map(data.status);
  return [
    ['Journeys', overview.length],
    ['Verified', completed.filter((status) => status === 'verified').length],
    ['Failed', completed.filter((status) => status === 'failed').length],
    ['Stale', completed.filter((status) => status === 'stale').length],
    [
      'Unmapped specs & routes',
      rows.filter((c) => c.status === 'missing').length,
    ],
  ];
}
function results(workspace: Workspace) {
  const { view, query, filters } = workspace;
  const data = catalogueFor(workspace);
  const { catalogue, fields, rows } = data;
  const matches = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const filtered = catalogue.filter((m) =>
    Object.entries(filters).every(([k, v]) => !v || fields(m)[k]?.includes(v))
  );
  const cards = filtered.filter((m) =>
    matches(
      [
        m.scenario.description,
        ...Object.values(fields(m)).flat(),
        ...m.scenario.actors.map((a) => a.name),
      ].join(' ')
    )
  );
  const shots = view === 'gallery' ? gallery(filtered, filters, matches) : [];
  const gaps = rows.filter((c) =>
    matches(
      [
        c.title,
        c.id,
        ...(c.related ?? []),
        c.owner,
        c.gapKind,
        c.focus?.scope,
        c.focus?.evidence,
        ...(c.cases ?? []),
        c.status,
        c.review,
        c.feature,
        c.source,
        c.reason,
        ...c.changed,
      ].join(' ')
    )
  );
  const filteredView =
    view === 'library' || view === 'gallery' || view === 'compare';
  return {
    ...workspace,
    ...data,
    shots,
    gaps,
    cards,
    filteredView,
    totals: libraryTotals(data),
    matches,
  };
}
export type DashboardState = ReturnType<typeof results>;
function Dashboard(props: Props) {
  const state = results(useDashboard(props));
  const {
    lib,
    refresh,
    selection,
    selected,
    closeRecording,
    running,
    view,
    navigate,
  } = state;
  return (
    <>
      <header>
        <Brand />
        <Switcher
          label="Workspace"
          value={selection ? '' : view}
          items={views}
          select={navigate}
        />
        <Button size="sm" variant="tertiary" onPress={refresh}>
          Refresh
        </Button>
      </header>
      <main>
        {running.length > 0 && (
          <p role="status">
            Capture in progress or interrupted ·{' '}
            {running.map((m) => m.scenario.title).join(' / ')}. Totals reflect
            the latest completed runs. Refresh to load new recordings.
          </p>
        )}
        {lib.problems.map((p) => (
          <p role="alert" key={p}>
            {p}
          </p>
        ))}
        {selected && selection ? (
          <Player
            key={`${selected.run}${selection.at}` + selection.actor}
            {...{ lib, m: selected, refresh, selection }}
            back={closeRecording}
          />
        ) : (
          <Browse {...state} />
        )}
      </main>
    </>
  );
}

function Browse(state: DashboardState) {
  if (state.view === 'screens') return <Screens {...state} />;
  if (state.view === 'cost') return <CostReport />;
  return <Walkthroughs {...state} />;
}
function Walkthroughs(state: DashboardState) {
  const { view, limit, expand, shots, gaps } = state;
  return (
    <>
      <Overview {...state} />
      {view === 'library' && <Guide empty={!state.lib.runs.length} />}
      <Changes {...state} />
      <Filters {...state} />
      {(view === 'library' || view === 'compare') && <Cards {...state} />}
      {view === 'gallery' && <Gallery {...state} />}
      {view === 'coverage' && <Coverage {...state} />}
      {view === 'notes' && <Feedback {...state} />}
      {(view === 'coverage'
        ? gaps.length
        : view === 'gallery'
          ? shots.length
          : 0) > limit && (
        <Button onPress={() => expand(limit + 60)}>Show more</Button>
      )}
    </>
  );
}
function Overview({ lib, view, totals }: DashboardState) {
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">
            Product review &nbsp; / &nbsp; {lib.version.revision}
          </div>
          <h1>{view === 'library' ? 'Experience library' : views[view]}</h1>
        </div>
        <span>
          {lib.runs.length} runs ·{' '}
          {lib.runs[0]
            ? lib.runs[0].started.slice(0, 16).replace('T', ' ') + ' UTC'
            : 'Awaiting capture'}
        </span>
      </div>
      {(view === 'library' || view === 'coverage') && (
        <section className="metrics">
          {totals.map(([label, n]) => (
            <div key={label}>
              <strong>{n}</strong> {label}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
function Filters(state: DashboardState) {
  const { query, setQuery, filteredView, view, history, showHistory, filter } =
    state;
  return (
    <div className="toolbar">
      <Input
        aria-label="Search"
        placeholder="Search experiences, people or states"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {filteredView && (
        <>
          <Facets {...state} />
          {view !== 'compare' && (
            <Button
              variant="secondary"
              size="sm"
              onPress={() => showHistory(!history)}
            >
              {history ? 'Latest only' : 'Show history'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              filter({});
              setQuery('');
            }}
          >
            Reset
          </Button>
        </>
      )}
    </div>
  );
}
function Facets({ catalogue, fields, filter, filters }: DashboardState) {
  return (
    <>
      {Object.keys(facetsKeys).map((key) => {
        const values = [
          ...new Set(catalogue.flatMap((m) => fields(m)[key] ?? [])),
        ].sort();
        return (
          <Choice
            key={key}
            label={key}
            items={{
              '': facetsKeys[key] ?? key,
              ...Object.fromEntries(
                values.map((v) => [v, key === 'actors' ? v + ' actors' : v])
              ),
            }}
            value={filters[key] ?? ''}
            select={(v) => filter({ ...filters, [key]: v })}
          />
        );
      })}
    </>
  );
}
function Cards(state: DashboardState) {
  const { cards } = state;
  return (
    <section className="cards">
      {cards.map((m) => (
        <JourneyCard key={m.run} m={m} state={state} />
      ))}
      {!cards.length && (
        <p>No matching captures. See Coverage for unrecorded journeys.</p>
      )}
    </section>
  );
}
function Poster({ m, watch }: { m: Manifest; watch: Workspace['watch'] }) {
  const spec = m.scenario;
  const focus =
    m.timeline.find((s) => !s.passed) ??
    m.timeline.find((s) => s.id === 'ply-3') ??
    m.timeline.find((s) =>
      [
        'opening',
        'move',
        'start',
        'board',
        'plans',
        'claim',
        'blocked',
        'join',
        'archive',
      ].includes(s.id)
    ) ??
    m.timeline.find((s) => s.id === 'pending') ??
    m.timeline.at(-1);
  const shots = focus?.shots ?? [];
  return (
    <button
      onClick={() => watch(m)}
      className="poster"
      aria-label={'Review ' + spec.title}
    >
      {shots.length > 0 && m.status !== 'running' ? (
        <span className="previews" data-grid={shots.length === 4}>
          {(shots.length === 4 ? shots : shots.slice(0, 1)).map((shot) => (
            <img
              key={shot.actor}
              width={384}
              height={216}
              loading="lazy"
              src={media(m, shot.thumb)}
              alt=""
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ))}
        </span>
      ) : (
        <span>Capture unavailable</span>
      )}
      <b>{clock(m.duration)}</b>
    </button>
  );
}
function JourneyCard({ m, state }: { m: Manifest; state: DashboardState }) {
  const spec = m.scenario;
  const { status, notes, watch, view, overview } = state;
  return (
    <Card key={m.run} className="tile">
      <Poster m={m} watch={watch} />
      <Card.Content>
        <div className="row">
          <Badge value={status(m)} />
          <Badge value={notes(m).at(-1)?.status ?? 'unreviewed'} />
          <small>
            {spec.device} · {spec.theme}
          </small>
        </div>
        <h2>{spec.title}</h2>
        <p>{spec.description}</p>
        <small>
          {spec.actors.map((a) => a.name).join(' / ')} · {m.timeline.length}{' '}
          steps
        </small>
        <details>
          <summary>
            {m.version.revision} · {m.started.slice(0, 10)}
          </summary>
          {spec.states.join(' · ')}
          <br />
          {m.media.map((v) => v.actor).join(' / ')}
          <br />
          {overview
            .find((c) => c.id === spec.id)
            ?.changed.slice(0, 6)
            .join(', ')}
        </details>
      </Card.Content>
      <Card.Footer>
        <Button fullWidth variant="secondary" onPress={() => watch(m)}>
          {view === 'compare' ? 'Compare runs' : 'Review journey'}
        </Button>
      </Card.Footer>
    </Card>
  );
}
function Gallery({ shots, limit, watch }: DashboardState) {
  return (
    <section className="cards">
      {shots.slice(0, limit).map(({ m, s, c, who }) => (
        <button
          className="still"
          key={m.run + c.image}
          onClick={() => watch(m, c.at, c.actor)}
        >
          <img
            width={384}
            height={216}
            loading="lazy"
            src={media(m, m.status === 'running' ? c.image : c.thumb)}
            alt={c.expected}
          />
          <strong>{s.action}</strong>
          <small>
            {who?.name} · {clock(c.at)} · {m.scenario.title}
          </small>
          <small>{c.route}</small>
        </button>
      ))}
      {!shots.length && <p>No matching states.</p>}
    </section>
  );
}
function Feedback({ lib, matches, choose }: DashboardState) {
  return (
    <section className="table">
      {!lib.feedback.length && (
        <p>No observations yet. Save feedback from a recording.</p>
      )}
      {lib.feedback
        .filter((n) => matches(JSON.stringify(n)))
        .map((n) => (
          <article key={n.date}>
            <Badge value={n.status} />
            <strong>
              {n.scenario} · {clock(n.at)} · {n.actor}
            </strong>
            <p>{n.observed}</p>
            <Button onPress={() => choose(n)}>Open</Button>
          </article>
        ))}
    </section>
  );
}
const facetsKeys: Record<string, string> = {
  feature: 'Feature',
  walkthrough: 'Journey',
  actors: 'Actors',
  role: 'Role',
  state: 'State',
  route: 'Route',
  device: 'Device',
  theme: 'Theme',
  status: 'Status',
  version: 'Version',
};
function routeMatches(pattern: string, path: string) {
  return (
    pattern === path ||
    (pattern.split('/').length === path.split('/').length &&
      pattern
        .split('/')
        .every((p, i) => p.startsWith(':') || p === path.split('/')[i]))
  );
}
function App() {
  const [lib, set] = useState<Library>();
  const [error, fail] = useState('');
  function refresh() {
    fetch('/library')
      .then((r) => r.json())
      .then((data) => {
        set(data);
        fail('');
      })
      .catch((e) => fail(String(e)));
  }
  useEffect(refresh, []);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {lib ? (
        <Dashboard lib={lib} refresh={refresh} />
      ) : (
        <p>Reading local recordings…</p>
      )}
    </>
  );
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);

function Brand() {
  return (
    <div className="brand">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="9" fill="var(--accent)" />
        <path d="m12 8 12 8-12 8z" fill="var(--accent-foreground)" />
      </svg>
      Experience review
    </div>
  );
}
