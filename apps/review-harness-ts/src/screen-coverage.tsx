// @io-wall-ok network

import { Button, Input } from '@heroui/react';
import {
  type ScreenReport,
  screenReport,
} from '@pkgs/experience-harness-ts/contracts';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Choice } from './controls';
import type { DashboardState } from './main';
import { CoverageSummary, Evidence, Inventory, Trend } from './screen-evidence';
import {
  type Entry,
  filterScreens,
  indexScreens,
  matrix,
  statuses,
} from './screens';

function freshness(report: ScreenReport, state: DashboardState) {
  const { commit, revision, changed } = state.lib.version;
  if (report.revision === revision) return 'current revision';
  if (report.revision !== commit) return 'different revision';
  return changed.length ? 'same commit · local changes' : 'current commit';
}

const reportUrl = '/experience-coverage/report.json';
export function Screens(state: DashboardState) {
  const [report, setReport] = useState<ScreenReport>();
  const [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setReport(undefined);
    setMessage('');
    fetch(reportUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          setMessage(
            response.status === 404
              ? 'No screen report available. Generate .cache/experience-coverage/report.json and refresh.'
              : 'The screen report is invalid or unavailable. Regenerate it and refresh.'
          );
          return;
        }
        const raw: unknown = await response.json();
        const parsed = screenReport.safeParse(raw);
        if (!parsed.success) {
          if (!controller.signal.aborted) {
            setMessage(
              'The screen report is invalid or unavailable. Regenerate it and refresh.'
            );
          }
          return;
        }
        if (!controller.signal.aborted) setReport(parsed.data);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage('Unable to load screen evidence. Refresh to retry.');
      });
    return () => controller.abort();
  }, [state.lib]);
  return (
    <section className="screens">
      <div className="heading">
        <div>
          <div className="eyebrow">Experience coverage</div>
          <h1>Screen verification</h1>
        </div>
        {report && (
          <div>
            <Badge value={freshness(report, state)} /> {report.revision} ·{' '}
            <time dateTime={report.generatedAt}>{report.generatedAt}</time> ·{' '}
            <a href={reportUrl}>Report JSON</a>
          </div>
        )}
      </div>
      {report ? (
        <Explorer report={report} state={state} />
      ) : (
        <p role={message ? 'alert' : 'status'}>
          {message || 'Reading screen evidence…'}
        </p>
      )}
    </section>
  );
}

type Props = { report: ScreenReport; state: DashboardState };
function Explorer({ report, state }: Props) {
  const [lost, setLost] = useState(new Set<string>());
  const { rows, choices } = useMemo(
    () => indexScreens(report, lost),
    [report, lost]
  );
  const { filters, filter, query, limit, expand } = state;
  const visible = filterScreens(rows, filters, query);
  function select(key: string, value: string) {
    filter({ ...filters, [key]: value });
    expand(36);
  }
  return (
    <>
      {report.coverage && <CoverageSummary coverage={report.coverage} />}
      <div className="metrics">
        {statuses.map((status) => (
          <div key={status}>
            <strong>
              {rows.filter(({ screen }) => screen.status === status).length}
            </strong>
            <Badge value={status} />
          </div>
        ))}
      </div>
      <Inventory report={report} state={state} />
      <Trend report={report} />
      <Toolbar {...{ state, choices, select, visible, rows }} />
      {!!visible.length && (
        <Matrix
          rows={visible}
          dimensions={[...choices.keys()]}
          select={select}
        />
      )}
      {!visible.length && (
        <p>
          {rows.length
            ? 'No matching variants. Reset filters to see all screens.'
            : 'There are no screen results in this report.'}
        </p>
      )}
      <div className="screen-list">
        {visible.slice(0, limit).map(({ screen }) => (
          <Evidence
            key={screen.key}
            screen={screen}
            lost={(hash) => setLost((prev) => new Set(prev).add(hash))}
          />
        ))}
      </div>
      {visible.length > limit && (
        <Button onPress={() => expand(limit + 36)}>Show more</Button>
      )}
    </>
  );
}

type ToolbarProps = {
  state: DashboardState;
  choices: Map<string, Set<string>>;
  select: (key: string, value: string) => void;
  visible: Entry[];
  rows: Entry[];
};
function Toolbar(props: ToolbarProps) {
  const { state, choices, select, visible, rows } = props;
  const { filters, filter, query, setQuery, expand } = state;
  return (
    <>
      <div className="toolbar">
        <Input
          aria-label="Search screen evidence"
          placeholder="Search IDs, reasons, targets or metrics"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            expand(36);
          }}
        />
        {[...choices].map(([key, values]) => (
          <Choice
            key={key}
            label={key}
            value={filters[key] ?? ''}
            items={{
              '': key,
              ...Object.fromEntries([...values].sort().map((v) => [v, v])),
            }}
            select={(value) => select(key, value)}
          />
        ))}
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            filter({});
            setQuery('');
            expand(36);
          }}
        >
          Reset
        </Button>
      </div>
      <div className="heading">
        <h2 aria-live="polite">
          {visible.length} of {rows.length} screen variants
        </h2>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => select('Status', 'unverified')}
        >
          Show unverified rows
        </Button>
      </div>
    </>
  );
}
function Matrix({
  rows,
  dimensions,
  select,
}: {
  rows: Entry[];
  dimensions: string[];
  select: (key: string, value: string) => void;
}) {
  const [axis, setAxis] = useState('Viewport');
  const options = dimensions.filter((d) => d !== 'Status');
  const groups = matrix(rows, axis);
  return (
    <details className="matrix panel" open>
      <summary>Coverage matrix</summary>
      <div className="toolbar">
        Group by
        <Choice
          label="Matrix dimension"
          value={axis}
          items={Object.fromEntries(options.map((d) => [d, d]))}
          select={setAxis}
        />
        <small>
          Counts include matching variants with this dimension. Select a row to
          filter.
        </small>
      </div>
      <Counts {...{ axis, groups, select }} />
    </details>
  );
}

function Counts({
  axis,
  groups,
  select,
}: {
  axis: string;
  groups: ReturnType<typeof matrix>;
  select: (key: string, value: string) => void;
}) {
  return (
    <div className="matrix-scroll">
      <table aria-label={'Screen coverage by ' + axis}>
        <thead>
          <tr>
            <th scope="col">{axis}</th>
            {statuses.map((status) => (
              <th key={status} scope="col">
                {status}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(([value, counts]) => (
            <tr key={value}>
              <th scope="row">
                <button onClick={() => select(axis, value)}>{value}</button>
              </th>
              {statuses.map((status) => (
                <td
                  key={status}
                  data-status={counts[status] ? status : undefined}
                >
                  {counts[status]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!groups.length && <p>No values reported for this dimension.</p>}
    </div>
  );
}
