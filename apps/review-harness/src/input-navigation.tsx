// @io-wall-ok network
import { Button } from '@heroui/react';
import {
  type InputMark,
  inputs,
} from '@platform/experience-harness/input-contracts';
import { useEffect, useState } from 'react';

type Props = {
  src: string;
  actor: string;
  at: number;
  duration: number;
  jump: (t: number) => void;
};

function useEvents(src: string) {
  const [events, update] = useState<InputMark[] | null>([]);
  useEffect(() => {
    const stop = new AbortController();
    fetch(src, { signal: stop.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!stop.signal.aborted) update(inputs.parse(data).events);
      })
      .catch(() => {
        if (!stop.signal.aborted) update(null);
      });
    return () => stop.abort();
  }, [src]);
  return events;
}

export function InputNavigation({ actor, at, duration, src, jump }: Props) {
  const events = useEvents(src);
  if (!events) return <small>Input navigation unavailable</small>;
  const moments = events
    .filter(
      (e) =>
        (actor === 'all' || actor === e.actor) &&
        e.at <= duration &&
        !['release', 'move', 'drag'].includes(e.kind)
    )
    .map((e) => Math.min(duration, e.at + 0.12));
  if (!moments.length) return null;
  const previous = moments.findLast((t) => t < at - 0.05);
  const next = moments.find((t) => t > at + 0.05);
  return (
    <div className="row" role="group" aria-label="Recorded interactions">
      <Button
        size="sm"
        variant="ghost"
        isDisabled={previous === undefined}
        onPress={() => {
          if (previous !== undefined) jump(previous);
        }}
      >
        ← Previous input
      </Button>
      <Button
        size="sm"
        variant="ghost"
        isDisabled={next === undefined}
        onPress={() => {
          if (next !== undefined) jump(next);
        }}
      >
        Next input →
      </Button>
    </div>
  );
}
