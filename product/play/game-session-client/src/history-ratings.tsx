import { t } from '@lingui/core/macro';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { RatingHistory } from '@product/game-companion-client/review';
import {
  RATING_MAX,
  RATING_MIN,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import { MULTIPLAYER_SPEEDS } from '@product/game-matchmaking-shared/time-control';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import type { GameHistoryRecord } from './use-game-records';

export function ratingText(row: GameHistoryRow) {
  const delta = row.ratingChange ?? 0;
  const change = delta > 0 ? '+' + String(delta) : String(delta);
  return row.ratingSample
    ? t`Started at ${row.ratingSample.text} · Rating ${change}`
    : t`Rating ${change}`;
}

export type RatingSample = {
  pool: string;
  start: number;
  text: string;
  time: number;
  delta: number;
};

export function validDelta(value: number | null | undefined): value is number {
  return (
    value != null &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= RATING_MAX - RATING_MIN
  );
}

function validStart(value: number, pool: string) {
  const speed = pool.split(':').at(-1);
  return (
    value >= RATING_MIN &&
    value <= RATING_MAX &&
    (speed === 'game' || MULTIPLAYER_SPEEDS.some((item) => item === speed))
  );
}

export function ratingSample(
  record: Pick<
    GameHistoryRecord,
    'matched' | 'result' | 'startedAt' | 'ratingPool'
  >,
  seat:
    | Pick<GameHistoryRecord['participants'][number], 'rating' | 'ratingChange'>
    | undefined
): RatingSample | undefined {
  const { ratingPool: pool, startedAt } = record;
  const text = seat?.rating;
  const delta = seat?.ratingChange;
  if (
    !record.matched ||
    record.result === 'aborted' ||
    !pool ||
    !startedAt ||
    !text ||
    !/^\d{1,5}\??$/.test(text) ||
    !validDelta(delta)
  )
    return undefined;
  const start = Number.parseInt(text, 10);
  const time = Date.parse(startedAt);
  return Number.isFinite(time) && validStart(start, pool)
    ? { pool, start, text, time, delta }
    : undefined;
}

export function ratingLabel(pool: string | undefined) {
  switch (pool?.split(':').at(-1)) {
    case 'bullet':
      return t`Bullet`;
    case 'blitz':
      return t`Blitz`;
    case 'rapid':
      return t`Rapid`;
    case 'daily':
      return t`Daily`;
    case 'classical':
      return t`Classical`;
    case 'game':
      return t`Untimed`;
    default:
      return undefined;
  }
}

function series(rows: readonly GameHistoryRow[]) {
  const points: { id: string; sample: RatingSample }[] = [];
  for (const { id, ratingSample } of rows) {
    if (ratingSample) points.push({ id, sample: ratingSample });
  }
  points.sort((a, b) => a.sample.time - b.sample.time);
  const latest = points.at(-1)?.sample;
  const first = points[0]?.sample;
  if (!first || !latest) return undefined;
  let net = 0;
  let gain = 0;
  let loss = 0;
  let best = '';
  let worst = '';
  const values: number[] = [];
  let provisional = false;
  for (const { id, sample } of points) {
    values.push(sample.start);
    provisional ||= sample.text.endsWith('?');
    net += sample.delta;
    if (sample.delta > gain) {
      gain = sample.delta;
      best = id;
    }
    if (sample.delta < loss) {
      loss = sample.delta;
      worst = id;
    }
  }
  return {
    latest,
    first,
    net,
    gain,
    loss,
    best,
    worst,
    values,
    provisional,
  };
}

type RatingProps = {
  rows: readonly GameHistoryRow[];
  onSelect: GameHistoryScreenViewProps['onSelect'];
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
};
type Summary = NonNullable<ReturnType<typeof series>>;

function ReviewChanges(props: {
  summary: Summary;
  onSelect: RatingProps['onSelect'];
}) {
  return (
    <>
      <Show when={props.summary.gain > 0}>
        <Action
          purpose="support"
          scope="item"
          label={t`Review biggest gain (+${props.summary.gain})`}
          run={() => props.onSelect(props.summary.best)}
          dataSet={{ testid: 'history-rating-gain' }}
        />
      </Show>
      <Show when={props.summary.loss < 0}>
        <Action
          purpose="support"
          scope="item"
          label={t`Review biggest loss (${props.summary.loss})`}
          run={() => props.onSelect(props.summary.worst)}
          dataSet={{ testid: 'history-rating-loss' }}
        />
      </Show>
    </>
  );
}

function RatingSummary(props: { summary: Summary }) {
  const date = dateTimeFormat(undefined, { dateStyle: 'medium' });
  const net = () =>
    props.summary.net > 0 ? '+' + props.summary.net : String(props.summary.net);
  return (
    <>
      <RatingHistory
        label={<Trans>Most recent starting rating</Trans>}
        values={props.summary.values}
        rating={props.summary.latest.text}
        ratingTestId="history-rating-at-start"
        chartTestId="history-rating-chart"
        showChange={false}
      />
      <Narrative purpose="metadata" update="event">
        <Trans>Net rating change in these games {net()}</Trans>
      </Narrative>
      <Narrative purpose="metadata">
        <Trans>
          Ratings at the start of matching games, oldest first.{' '}
          {date.format(props.summary.first.time)} –{' '}
          {date.format(props.summary.latest.time)}
        </Trans>
      </Narrative>
      <Show when={props.summary.provisional}>
        <Narrative purpose="metadata">
          <Trans>A question mark means the rating was provisional.</Trans>
        </Narrative>
      </Show>
    </>
  );
}

export function RatingBreakdown(props: RatingProps) {
  const summary = createMemo(() => series(props.rows));
  return (
    <Show
      when={summary()}
      fallback={
        <Narrative purpose="metadata">
          <Trans>No rated games match this search.</Trans>
        </Narrative>
      }
    >
      {(current) => (
        <>
          <RatingSummary summary={current()} />
          <ReviewChanges summary={current()} onSelect={props.onSelect} />
          {props.records(props.rows)}
        </>
      )}
    </Show>
  );
}
