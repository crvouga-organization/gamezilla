import { Button } from '@heroui/react';
import { Timeline } from '@heroui-pro/react/timeline';
import type { Library, Manifest } from '@pkgs/experience-harness-ts/contracts';
import { useEffect, useRef, useState } from 'react';
import { Badge, Choice, clock, media, Switcher } from './controls';

import { copyNote } from './copy';
import { Compare, Notes } from './feedback';
import { InputNavigation } from './input-navigation';
import { watchLink } from './links';

type PlayerProps = {
  lib: Library;
  m: Manifest;
  selection: { at: number; actor: string };
  back: () => void;
  refresh: () => void;
};
function usePlayback({ m, selection }: PlayerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const playing = useRef(false);
  const [at, setTime] = useState(selection.at);
  const [actor, show] = useState(selection.actor);
  const [speed, rate] = useState('1');
  const [error, fail] = useState('');
  const rec =
    m.media.find((v) => v.actor === actor) ??
    m.media.find((v) => v.actor === 'all') ??
    m.media[0];
  const index = Math.max(
    0,
    m.timeline.findLastIndex((s) => s.start <= at + 0.001)
  );
  const step = m.timeline[index];
  function seek(time: number) {
    const next = Math.max(0, Math.min(time, m.duration));
    setTime(next);
    if (video.current && rec) video.current.currentTime = next + rec.offset;
  }
  function move(n: number) {
    const s = m.timeline[index + n];
    if (s)
      seek(
        s.shots.find((c) => c.actor === actor)?.at ?? s.shots[0]?.at ?? s.start
      );
  }
  function switchTo(who: string, time: number) {
    playing.current = !!video.current && !video.current.paused;
    fail('');
    if (who === actor || !m.media.some((v) => v.actor === who)) seek(time);
    else {
      setTime(time);
      show(who);
    }
  }
  return {
    actor,
    at,
    video,
    playing,
    speed,
    rate,
    fail,
    error,
    rec,
    setTime,
    step,
    index,
    seek,
    move,
    switchTo,
  };
}
type Playback = ReturnType<typeof usePlayback> & PlayerProps;
function toggleVideo(v: HTMLVideoElement) {
  if (v.paused) void v.play();
  else v.pause();
}
function useShortcuts({ video, back, move }: Playback) {
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(
          'input, textarea, select, button, video, [contenteditable]'
        )
      )
        return;
      if (e.key === '[') move(-1);
      if (e.key === ']') move(1);
      if (e.key === 'Escape') back();
      if (e.key === ' ' && video.current) {
        e.preventDefault();
        toggleVideo(video.current);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
}
export function Player(props: PlayerProps) {
  const playback = { ...props, ...usePlayback(props) };
  const { lib, m, actor, at, step, back, refresh } = playback;
  useShortcuts(playback);
  return (
    <>
      <div className="heading">
        <div>
          <Button size="sm" variant="ghost" onPress={back}>
            ← Back to results
          </Button>
          <h1>{m.scenario.title}</h1>
          <small>
            {m.version.revision} ·{' '}
            {m.started.slice(0, 19).replace('T', ' ') + ' UTC'} ·{' '}
            {m.scenario.device} · {m.scenario.theme}
          </small>
        </div>
        <div className="row">
          <Share {...{ m, actor, at }} />
          <Badge value={m.status} />
        </div>
      </div>
      <div className="row roster">
        {m.scenario.actors.map((a) => (
          <span key={a.id} data-active={step?.active.includes(a.id)}>
            {a.id} · {a.name} · {a.role}
          </span>
        ))}
      </div>
      <div className="studio">
        <section>
          <Perspectives {...playback} />
          <Movie {...playback} />
          <Transport {...playback} />
          <Checkpoints {...playback} />
        </section>
        <Chapters {...playback} />
      </div>
      <Diagnostics m={m} seek={playback.seek} />
      {step && (
        <>
          <Notes
            pause={() => playback.video.current?.pause()}
            {...{ lib, m, at, actor, step, refresh }}
          />
          <Compare {...{ lib, m, actor, step }} />
        </>
      )}
    </>
  );
}
function Perspectives({ m, rec, at, speed, rate, video, switchTo }: Playback) {
  const actors = Object.fromEntries(
    m.media
      .slice()
      .sort((a, b) => Number(b.actor === 'all') - Number(a.actor === 'all'))
      .map((v) => [
        v.actor,
        v.actor === 'all'
          ? 'Composite'
          : (m.scenario.actors.find((a) => a.id === v.actor)?.name ?? v.actor),
      ])
  );
  return (
    <div className="row bar">
      {rec && (
        <Switcher
          label="Perspective"
          items={actors}
          value={rec.actor}
          select={(id) => switchTo(id, at)}
        />
      )}
      <Choice
        label="Speed"
        value={speed}
        items={{
          '0.5': '0.5×',
          '1': '1×',
          '1.5': '1.5×',
          '2': '2×',
          '3': '3×',
        }}
        select={(s) => {
          rate(s);
          if (video.current) video.current.playbackRate = Number(s);
        }}
      />
    </div>
  );
}
function Movie({
  rec,
  at,
  m,
  speed,
  video,
  playing,
  fail,
  error,
  setTime,
}: Playback) {
  return (
    <>
      {' '}
      {rec ? (
        <video
          width={1280}
          height={720}
          key={rec.file}
          controls
          playsInline
          ref={video}
          src={media(m, rec.file)}
          aria-label={m.scenario.title + ' ' + rec.actor}
          onError={() =>
            fail('Recording unavailable or unsupported by this browser.')
          }
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            v.currentTime = at + rec.offset;
            v.playbackRate = Number(speed);
            if (playing.current) void v.play();
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime - rec.offset;
            if (t > m.duration + 0.04) {
              e.currentTarget.pause();
              e.currentTarget.currentTime = rec.offset + m.duration;
            }
            setTime(Math.max(0, Math.min(m.duration, t)));
          }}
        >
          <track kind="captions" />
        </video>
      ) : (
        <p role="alert">No playable video was finalized.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {rec && !rec.sync && <p role="alert">Timing could not be verified.</p>}
    </>
  );
}
function Transport({ at, m, index, move, rec, video, seek }: Playback) {
  return (
    <div className="row bar">
      <Button
        size="sm"
        variant="secondary"
        isDisabled={index === 0}
        onPress={() => move(-1)}
      >
        [ Previous
      </Button>
      <strong>
        {clock(at)} / {clock(m.duration)}
      </strong>
      <Button
        size="sm"
        variant="secondary"
        isDisabled={index >= m.timeline.length - 1}
        onPress={() => move(1)}
      >
        Next ]
      </Button>
      {!!rec?.inputs && (
        <InputNavigation
          src={media(m, 'inputs.json')}
          actor={rec.actor}
          at={at}
          duration={m.duration}
          jump={(t) => {
            video.current?.pause();
            seek(t);
          }}
        />
      )}
    </div>
  );
}
function Checkpoints({ step, m, switchTo }: Playback) {
  if (!step) return null;
  return (
    <>
      <h2>
        {step.chapter} · {step.action}
      </h2>
      <p>{step.expected}</p>
      <div className="stills">
        {step.shots.map((c) => (
          <div key={c.actor}>
            <button onClick={() => switchTo(c.actor, c.at)}>
              <img
                width={384}
                height={216}
                src={media(m, m.status === 'running' ? c.image : c.thumb)}
                alt={c.expected}
              />
              {c.actor} · {clock(c.at)}
            </button>{' '}
            <a href={media(m, c.image)} target="_blank" rel="noreferrer">
              Full size ↗
            </a>
          </div>
        ))}
      </div>
      <details>
        <summary>Observed states and assertions · {step.checks.length}</summary>
        {step.shots.map((c) => (
          <p key={c.actor}>
            <strong>
              {c.actor} · {c.route}
            </strong>{' '}
            {c.observed}
          </p>
        ))}
        {step.checks.map((c, i) => (
          <p key={i}>
            {c.passed ? '✓' : '×'} {c.actor} · {c.expected} → {c.observed}
          </p>
        ))}
      </details>
    </>
  );
}
function Chapters({ m, index, seek }: Playback) {
  return (
    <aside>
      <h2>Shared timeline</h2>
      <Timeline density="compact">
        {m.timeline.map((s, i) => (
          <Timeline.Item
            key={s.id}
            status={!s.passed ? 'danger' : index === i ? 'current' : 'muted'}
          >
            <Timeline.Rail>
              <Timeline.Marker />
              <Timeline.Connector />
            </Timeline.Rail>
            <Timeline.Content>
              <button
                aria-current={index === i ? 'step' : undefined}
                onClick={() => seek(s.start)}
              >
                <small>
                  {clock(s.start)} · {s.chapter} · {s.active.join(' + ')}
                </small>
                {s.action} {!s.passed && ' · Failed'}
              </button>
            </Timeline.Content>
          </Timeline.Item>
        ))}
      </Timeline>
    </aside>
  );
}
function Diagnostics({ m, seek }: Pick<Playback, 'm' | 'seek'>) {
  return (
    <details open={m.status === 'failed'}>
      <summary>Diagnostics and files · {m.diagnostics.length}</summary>
      <div className="row">
        <a href={media(m, 'manifest.json')}>Manifest</a>
        {m.traces.map((t) => (
          <a key={t} href={media(m, t)}>
            Trace {t}
          </a>
        ))}
        {m.media.some((v) => v.inputs !== undefined) && (
          <a href={media(m, 'inputs.json')}>Input events</a>
        )}
        {m.contact && <a href={media(m, m.contact)}>Contact sheet</a>}
      </div>
      {m.media.map((v) => (
        <p key={v.actor}>
          <a href={media(m, v.file)}>{v.file}</a> · {v.width} × {v.height} ·
          offset {v.offset.toFixed(3)}s · drift {v.drift.toFixed(3)}s ·{' '}
          {v.sync ? 'synchronized' : 'unverified'}
        </p>
      ))}
      {m.diagnostics.map((d, i) => (
        <p key={i}>
          <button onClick={() => seek(d.at)}>
            {clock(d.at)} · {d.step} · {d.actor} · {d.kind}
          </button>{' '}
          {d.message}
        </p>
      ))}
    </details>
  );
}

function Share({ m, actor, at }: Pick<Playback, 'm' | 'actor' | 'at'>) {
  const [message, setMessage] = useState('');
  const url = watchLink(m, actor, at);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onPress={async () => {
          try {
            await copyNote(url);
            setMessage('Copied');
          } catch {
            setMessage('Link');
          }
        }}
        onBlur={() => setMessage('')}
      >
        Copy local link
      </Button>
      <span aria-live="polite">
        {message === 'Link' ? <a href={url}>Open link</a> : message}
      </span>
    </>
  );
}
