// @io-wall-ok network clock

import { Button, TextArea } from '@heroui/react';
import type {
  Feedback,
  Library,
  Manifest,
  Step,
} from '@pkgs/experience-harness-ts/contracts';
import { useEffect, useState } from 'react';
import { Badge, Choice, clock, media } from './controls';
import { copyNote } from './copy';
import { watchLink } from './links';

type Target = {
  lib: Library;
  m: Manifest;
  step: Step;
  actor: string;
  at: number;
  pause: () => void;
  refresh: () => void;
};
function useFeedback({ m, actor, step, at, refresh }: Target) {
  const [draft, write] = useState('');
  const [result, tell] = useState('');
  const shot = step.shots.find((c) => c.actor === actor);
  async function save(status: Feedback['status']) {
    const n: Feedback = {
      schema: 1,
      scenario: m.scenario.id,
      run: m.run,
      version: m.version.revision,
      actor,
      step: step.id,
      at,
      image: shot?.image ?? step.shots.map((c) => c.image).join(', '),
      expected: step.expected,
      observed: draft,
      status,
      date: new Date().toISOString(),
    };
    try {
      const r = await fetch('/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(n),
      });
      if (!r.ok) throw Error('Unable to save observation');
      tell('Saved locally');
      write('');
      refresh();
    } catch {
      tell('Save failed. Your draft is still here.');
    }
  }
  return { draft, write, save, result, tell };
}
export function Notes(target: Target) {
  const { m, lib, actor, at, step } = target;
  const { draft, write, save, result, tell } = useFeedback(target);
  return (
    <section className="panel">
      <h2>Review notes</h2>
      <p>
        {actor} · {clock(at)} · {step.action} · Expected {step.expected}
      </p>
      <TextArea
        fullWidth
        aria-label="Observation"
        onFocus={target.pause}
        placeholder="What did you observe?"
        value={draft}
        onChange={(e) => write(e.target.value)}
      />
      <Actions {...{ save, draft, result }} />
      <Previous {...{ lib, m, tell }} />
    </section>
  );
}
function Actions({
  draft,
  save,
  result,
}: Pick<ReturnType<typeof useFeedback>, 'draft' | 'save' | 'result'>) {
  return (
    <div className="row">
      <Button
        size="sm"
        onPress={() => save('comment')}
        isDisabled={!draft.trim()}
      >
        Save observation
      </Button>
      <Button
        size="sm"
        variant="secondary"
        isDisabled={!draft.trim()}
        onPress={() => save('changes requested')}
      >
        Request changes
      </Button>
      <Button
        size="sm"
        variant="tertiary"
        onPress={() => {
          if (
            window.confirm('Approve this entire recording as a human reviewer?')
          )
            void save('human-approved');
        }}
      >
        Approve recording
      </Button>
      <span role="status">{result}</span>
    </div>
  );
}
function Previous({
  lib,
  m,
  tell,
}: Pick<Target, 'lib' | 'm'> & { tell: (text: string) => void }) {
  return (
    <>
      {lib.feedback
        .filter((f) => f.run === m.run)
        .map((f) => (
          <p key={f.date}>
            <Badge value={f.status} /> {f.actor} · {clock(f.at)} · {f.step}{' '}
            &nbsp; {f.observed}{' '}
            <Button
              size="sm"
              variant="ghost"
              onPress={() =>
                copyNote(
                  [
                    f.run,
                    watchLink(m, f.actor, f.at),
                    f.actor + ' at ' + f.at.toFixed(2) + 's · ' + f.step,
                    f.image,
                    'Expected ' + f.expected,
                    'Observed ' + f.observed,
                    f.status,
                  ].join('\n')
                )
                  .then(() => tell('Copied'))
                  .catch(() => tell('Clipboard unavailable'))
              }
            >
              Copy for agent
            </Button>
          </p>
        ))}
    </>
  );
}
type Comparison = Pick<Target, 'm' | 'step' | 'lib' | 'actor'>;
function useComparison({ m, step, lib, actor }: Comparison) {
  const previous = lib.runs.filter(
    (r) => r.scenario.id === m.scenario.id && r.run !== m.run
  );
  const [id, set] = useState('');
  const other =
    previous.find((r) => r.run === id) ??
    previous.find(
      (r) =>
        r.status === 'verified' && r.version.revision !== m.version.revision
    ) ??
    previous.find((r) => r.status === 'verified') ??
    previous[0];
  const [split, slide] = useState(50);
  const [changes, showFiles] = useState<string[]>([]);
  useEffect(() => {
    if (!other) return;
    let active = true;
    const params = new URLSearchParams({ before: other.run, after: m.run });
    fetch('/compare?' + params.toString())
      .then((r): Promise<unknown> => r.json())
      .then((data) => {
        if (!active) return;
        if (
          typeof data === 'object' &&
          data !== null &&
          'files' in data &&
          Array.isArray(data.files) &&
          data.files.every((file): file is string => typeof file === 'string')
        ) {
          showFiles(data.files);
        } else {
          showFiles(['Comparison unavailable']);
        }
      })
      .catch(() => {
        if (active) showFiles(['Comparison unavailable']);
      });
    return () => {
      active = false;
    };
  }, [m.run, other?.run]);
  const who = actor === 'all' ? m.scenario.actors[0]?.id : actor;
  const a = other?.timeline
    .find((s) => s.id === step.id)
    ?.shots.find((c) => c.actor === who);
  const b = step.shots.find((c) => c.actor === who);
  return { m, step, who, previous, set, other, a, b, split, slide, changes };
}
export function Compare(props: Comparison) {
  const view = useComparison(props);
  const { m, other, previous, set, changes } = view;
  return (
    <section className="panel">
      <h2>Compare checkpoints</h2>
      {other ? (
        <>
          <Choice
            label="Reference"
            value={other.run}
            items={Object.fromEntries(
              previous.map((r) => [
                r.run,
                r.version.revision +
                  ' · ' +
                  r.started.slice(0, 19).replace('T', ' ') +
                  ' UTC · ' +
                  r.status,
              ])
            )}
            select={set}
          />
          <Delta reference={other} current={m} step={props.step} />
          <Wipe {...view} />
          <details>
            <summary>
              Potentially relevant files between recordings · {changes.length}
            </summary>
            <p>{changes.join(' · ') || 'No recorded product changes'}</p>
            {[other, m].map((r) => (
              <p key={r.run}>
                {r.version.revision} ·{' '}
                {r.version.changed.join(' · ') || 'Clean working tree'}
              </p>
            ))}
          </details>
        </>
      ) : (
        <p>No second recording of this journey yet.</p>
      )}
    </section>
  );
}

function Wipe({
  m,
  step,
  who,
  other,
  a,
  b,
  split,
  slide,
}: ReturnType<typeof useComparison>) {
  if (!other || !a || !b)
    return <p>No matching step and actor in the reference.</p>;
  return (
    <>
      <p>
        {step.id} · {who} · Reference {clock(a.at)} / current {clock(b.at)}
      </p>
      <div className="wipe">
        <img width={384} height={216} src={media(m, b.image)} alt="Current" />
        <img
          width={384}
          height={216}
          style={{ clipPath: `inset(0 ${100 - split}` + '% 0 0)' }}
          src={media(other, a.image)}
          alt="Reference"
        />
      </div>
      <label>
        Reveal reference{' '}
        <input
          aria-label="Reveal reference"
          type="range"
          value={split}
          onChange={(e) => slide(Number(e.target.value))}
        />
      </label>
      <div className="pair">
        {[[other, a] as const, [m, b] as const].map(([run, shot]) => (
          <div key={run.run}>
            <p>
              {run.version.revision} · {shot.observed}
            </p>
            {run.media.some((v) => v.actor === 'all') && (
              <video
                width={1280}
                height={720}
                controls
                preload="none"
                src={`${media(run, 'composite.mp4') + '#t='}${shot.at}`}
              >
                <track kind="captions" />
              </video>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
function Delta({
  reference,
  current,
  step,
}: {
  reference: Manifest;
  current: Manifest;
  step: Step;
}) {
  const earlier = reference.timeline.find((s) => s.id === step.id);
  const ids = new Set(reference.timeline.map((s) => s.id));
  const added = current.timeline.filter((s) => !ids.has(s.id));
  const removed = reference.timeline.filter(
    (s) => !current.timeline.some((c) => c.id === s.id)
  );
  return (
    <details>
      <summary>
        Changes to the journey · {added.length} added · {removed.length} removed
      </summary>
      {added.map((s) => (
        <p key={s.id}>
          Added · {s.chapter} · {s.action}
        </p>
      ))}
      {removed.map((s) => (
        <p key={s.id}>
          Removed · {s.chapter} · {s.action}
        </p>
      ))}
      {earlier && (
        <>
          <p>
            Reference · {earlier.expected} ·{' '}
            {earlier.passed ? 'Passed' : 'Failed'}
          </p>
          <p>
            Current · {step.expected} · {step.passed ? 'Passed' : 'Failed'}
          </p>
        </>
      )}
    </details>
  );
}
