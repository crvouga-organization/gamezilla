import { Button } from '@heroui/react';
import type {
  Manifest,
  Coverage as Row,
} from '@platform/experience-harness/contracts';
import { Badge } from './controls';
import type { DashboardState } from './main';
export function Coverage({ gaps, limit, latest, watch }: DashboardState) {
  return (
    <>
      <p>
        Each specification file is an audit item. Related footage may cover only
        some of its cases. Verification applies to the recorded steps.
      </p>
      <section className="table">
        {gaps.slice(0, limit).map((c) => {
          const links = latest.filter(
            (m) => m.scenario.id === c.id || c.related?.includes(m.scenario.id)
          );
          return (
            <article key={c.id}>
              <div>
                <Badge value={c.status} />
                {c.review && <Badge value={c.review} />}
              </div>
              <div>
                <strong>{c.title}</strong>
                <small>
                  {c.feature} · {c.source}
                </small>
              </div>
              <div>
                <div>
                  {c.focus && <strong>{c.focus.scope}</strong>}
                  {c.focus?.evidence && (
                    <small>Recorded step · {c.focus.evidence}</small>
                  )}
                  {c.gapKind && <Badge value={c.gapKind} />}
                </div>
                {c.reason}
                {!!c.cases?.length && (
                  <details>
                    <summary>{c.cases.length} specification cases</summary>
                    {c.owner && (
                      <>
                        <small>Automated checks in {c.owner}</small>
                        <code>bun run spec {c.source}</code>
                      </>
                    )}
                    <ol>
                      {c.cases.map((name, i) => (
                        <li key={i}>{name}</li>
                      ))}
                    </ol>
                  </details>
                )}
                <small>{c.changed.slice(0, 8).join(' • ')}</small>
              </div>
              <Related {...{ links, watch, row: c }} />
            </article>
          );
        })}
      </section>
    </>
  );
}
export function Changes({ view, latest, rows, watch }: DashboardState) {
  if (view !== 'coverage') return null;
  const changed = rows.filter((c) => c.changed.length);
  if (!changed.length) return null;
  return (
    <details className="panel">
      <summary>
        {changed.length} journeys with potential changes since capture
      </summary>
      {changed.map((c) => {
        const run = latest.find((m) => m.run === c.run);
        return (
          <div key={c.id}>
            <h2>{c.title}</h2>
            <p>{c.changed.join(' · ')}</p>
            {run && (
              <Button size="sm" onPress={() => watch(run)}>
                Open recording
              </Button>
            )}
          </div>
        );
      })}
    </details>
  );
}

function Related({
  links,
  watch,
  row,
}: {
  row: Row;
  links: Manifest[];
  watch: DashboardState['watch'];
}) {
  if (!links.length) return null;
  return (
    <div>
      {links.map((m) => {
        const target =
          row.focus?.scenario === m.scenario.id ? row.focus : undefined;
        const step = m.timeline.find((s) => s.id === target?.step);
        const label = step
          ? step.action
          : target
            ? 'Target step unavailable'
            : links.length === 1
              ? 'Review'
              : m.scenario.id;
        return (
          <Button
            key={m.run}
            size="sm"
            variant="secondary"
            isDisabled={!!target && !step}
            onPress={() => watch(m, step?.start ?? 0)}
            title={label}
            aria-label={'Review ' + m.scenario.title + ' · ' + label}
          >
            {step ? 'Play step' : target ? 'Unavailable' : label}
          </Button>
        );
      })}
    </div>
  );
}
