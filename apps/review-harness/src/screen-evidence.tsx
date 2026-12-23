import { Button } from '@heroui/react';
import type { ScreenReport } from '@platform/experience-harness/contracts';
import { Badge } from './controls';
import type { DashboardState } from './main';
import { comparison, gameKey, type Screen } from './screens';

export function Inventory({
  report,
  state,
}: {
  report: ScreenReport;
  state: DashboardState;
}) {
  const { games, routes, exclusions, policy, rows } = report;
  const titles = new Set(rows.map((r) => r.title));
  return (
    <details className="panel">
      <summary>
        Inventory & policy · {titles.size} screens · {games.length} games ·{' '}
        {routes.length} routes · {exclusions.length} exclusions
      </summary>
      <p>{policy || 'No policy recorded.'}</p>
      <h2>Exclusions</h2>
      {exclusions.length ? (
        <ul>
          {exclusions.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : (
        <p>No exclusions recorded.</p>
      )}
      <h2>Walkthroughs</h2>
      <p>
        Recordings are linked by game feature or declared route. Each verifies
        its own recorded steps.
      </p>
      <Recordings report={report} state={state} />
    </details>
  );
}

export function CoverageSummary({
  coverage,
}: {
  coverage: NonNullable<ScreenReport['coverage']>;
}) {
  const { stories, seed, selected, combinations, gaps } = coverage;
  return (
    <>
      <p>
        <strong>{selected.toLocaleString('en-US')} selected</strong> from{' '}
        {combinations.toLocaleString('en-US')} modeled combinations ·{' '}
        {(combinations - selected).toLocaleString('en-US')} outside this run ·{' '}
        {stories.toLocaleString('en-US')} stories · seed {seed}
      </p>
      {gaps.length > 0 && (
        <ul role="alert">
          {gaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function Recordings({
  report,
  state,
}: {
  report: ScreenReport;
  state: DashboardState;
}) {
  const { games, routes } = report;
  const { latest, watch, status } = state;
  return (
    <div className="pair">
      {[games, routes].map((values, i) => (
        <div key={i}>
          <h2>{i ? 'Routes' : 'Games'}</h2>
          {!values.length && <p>None reported.</p>}
          {values.map((value) => {
            const related = latest.filter(({ scenario }) =>
              i
                ? scenario.routes.includes(value)
                : scenario.features.map(gameKey).includes(gameKey(value))
            );
            return (
              <details key={value}>
                <summary>
                  {value} · {related.length || 'No'} recordings
                </summary>
                {related.map((run) => (
                  <div key={run.run} className="row">
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => watch(run)}
                    >
                      {run.scenario.title}
                    </Button>
                    <Badge value={status(run)} />
                    <small>
                      {run.scenario.actors.length} actors ·{' '}
                      {run.timeline.length} steps · {run.version.revision}
                    </small>
                  </div>
                ))}
              </details>
            );
          })}
        </div>
      ))}
    </div>
  );
}
export function Trend({ report }: { report: ScreenReport }) {
  return (
    <details className="panel">
      <summary>Verification history · {report.history.length} reports</summary>
      {!report.history.length && <p>No historical results available.</p>}
      {report.history.map(
        ({ revision, generatedAt, passed, failed, unverified }) => (
          <div className="trend" key={revision + generatedAt}>
            <div>
              <strong>{revision}</strong>
              <small>{generatedAt}</small>
            </div>
            <div className="distribution" aria-hidden="true">
              <span style={{ flex: passed }} />
              <span style={{ flex: failed }} />
              <span style={{ flex: unverified }} />
            </div>
            <span>
              {passed} passed · {failed} failed · {unverified} unverified
            </span>
          </div>
        )
      )}
    </details>
  );
}

type Lost = (hash: string) => void;
function Picture({
  hash,
  label,
  lost,
}: {
  hash: string | undefined;
  label: string;
  lost: Lost;
}) {
  if (!hash) return <p>{label} image unavailable</p>;
  const url = '/experience-coverage/images/' + hash + '.png';
  return (
    <figure>
      <a href={url} target="_blank" rel="noreferrer">
        <img
          width={384}
          height={240}
          src={url}
          alt={label + ' screenshot'}
          loading="lazy"
          onError={() => lost(hash)}
        />
        {label} · Open full size
      </a>
    </figure>
  );
}

export function Evidence({ screen, lost }: { screen: Screen; lost: Lost }) {
  const {
    title,
    storyName,
    storyId,
    key,
    globals,
    width,
    height,
    status,
    image,
    previousImage,
  } = screen;
  return (
    <article className="panel">
      <div className="row">
        <Badge value={status} />
        <h2>
          {title} · {storyName}
        </h2>
        <span>
          {width} × {height}
        </span>
      </div>
      <small>
        <code>{key}</code>
        {key !== storyId && (
          <>
            {' '}
            · Story <code>{storyId}</code>
          </>
        )}
      </small>
      <div className="row roster">
        {Object.entries(globals).map(([name, value]) => (
          <span key={name}>
            {name} · {value}
          </span>
        ))}
      </div>
      <div className="pair">
        <Findings screen={screen} />
        <section>
          <div className="row">
            <strong>Visual evidence</strong>
            <Badge value={comparison(screen)} />
          </div>
          <div className="pair pictures">
            <Picture hash={previousImage} label="Previous" lost={lost} />
            <Picture hash={image} label="Current" lost={lost} />
          </div>
        </section>
      </div>
    </article>
  );
}

function Findings({ screen }: { screen: Screen }) {
  const { reason, metrics, findings } = screen;
  return (
    <section>
      <p>{reason || 'No reason supplied.'}</p>
      <strong>Findings · {findings.length}</strong>
      {!findings.length && <p>No findings recorded.</p>}
      {findings.map(({ category, rule, target, detail }, index) => (
        <div key={index} className="finding">
          <strong>
            {category} · {rule}
          </strong>
          <small>
            <code>{target}</code>
          </small>
          {detail}
        </div>
      ))}
      <h2>Measurements</h2>
      {!Object.keys(metrics).length && <p>No measurements recorded.</p>}
      <dl className="measurements">
        {Object.entries(metrics).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{name.endsWith('Ms') ? value.toFixed(2) + ' ms' : value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
