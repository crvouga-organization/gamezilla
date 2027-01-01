export { TrailPreview } from '../trail-arena/index';

import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { type KeyHint, KeyHints } from '@platform/ui-client/key-hints';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { useUiCue } from '@platform/ui-client/theme-context';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, For, Show } from 'solid-js';
import { TrailArena } from '../trail-arena/index';
import {
  type Rider,
  raceCamera,
  racePlan,
  type TrailRaceProps,
  trailCrashes,
  trailRiders,
} from './model';
import styles from './race.module.css';

export { trailRiders } from './model';

type Driver = { readonly side: Rider; readonly name: string };
function riderName(driver: Driver | undefined) {
  if (!driver) throw new Error('Missing steering side');
  return driver.name;
}

function touchRegionLabels(
  controlled: readonly Driver[],
  steerable: (side: Driver) => boolean
): readonly [string, string] | undefined {
  if (controlled.length !== 2 || !controlled.some(steerable)) return undefined;
  return [
    t`Left: ${riderName(controlled[1])}`,
    t`Right: ${riderName(controlled[0])}`,
  ];
}

function SteeringHint(props: {
  keys: boolean;
  id: string;
  sides: readonly Driver[];
}): JSX.Element {
  return (
    <Supplement purpose="description" id={props.id}>
      <Show
        when={props.keys}
        fallback={
          <Show
            when={props.sides.length > 1}
            fallback={
              <Trans>
                Swipe the arena or tap toward your turn. Avoid solid walls and
                every trail. Keyboard: click or Tab to the arena, then use arrow
                keys or W, A, S and D.
              </Trans>
            }
          >
            <Trans>
              Swipe your half. Avoid solid walls and trails. Keyboard: click or
              Tab to the arena. {riderName(props.sides[0])} uses arrow keys;{' '}
              {riderName(props.sides[1])} uses W, A, S and D.
            </Trans>
          </Show>
        }
      >
        <Show
          when={props.sides.length > 1}
          fallback={
            <Trans>
              Click the arena or Tab to it, then steer with arrow keys or W, A,
              S and D. You can also drag to steer. Avoid solid walls and trails.
            </Trans>
          }
        >
          <Trans>
            Focus the arena. {riderName(props.sides[0])} uses arrow keys;{' '}
            {riderName(props.sides[1])} uses W, A, S and D. Avoid solid walls
            and every trail. You can also drag your half to steer.
          </Trans>
        </Show>
      </Show>
    </Supplement>
  );
}

const STEERING_KEYS = [
  ['←', '↑', '→', '↓'],
  ['W', 'A', 'S', 'D'],
] as const;

function sharedKeyHints(
  sides: readonly Driver[],
  steerable: (side: Driver) => boolean
): readonly KeyHint[] {
  const riding = sides.some(steerable);
  return sides.flatMap((side, index) => {
    const keys = STEERING_KEYS[index];
    return keys !== undefined && (steerable(side) || !riding)
      ? [{ keys, label: riderName(side) }]
      : [];
  });
}

function SteeringKeys(props: {
  sides: readonly Driver[];
  steerable: (side: Driver) => boolean;
  testId: string;
}): JSX.Element {
  return (
    <KeyHints
      hints={
        props.sides.length > 1
          ? sharedKeyHints(props.sides, props.steerable)
          : [
              { keys: STEERING_KEYS[0], label: t`or` },
              { keys: STEERING_KEYS[1], label: t`steer` },
            ]
      }
      concealed={!props.sides.some(props.steerable)}
      testId={`${props.testId}-steering-keys`}
    />
  );
}

function Scores(props: { race: TrailRaceProps }) {
  const standings = createMemo(() => props.race.state, {
    equals: (a, b) =>
      a.riders === b.riders &&
      a.scores === b.scores &&
      a.round === b.round &&
      a.phase === b.phase &&
      a.targetScore === b.targetScore &&
      a.overtime === b.overtime,
  });
  return (
    <Supplement purpose="description">
      <For keyed={false} each={standings().riders}>
        {(rider, index) => (
          <Phrase
            purpose="value"
            testId={`${props.race.testId}-score-${rider().seat}`}
            dataSet={{
              score: String(standings().scores[index] ?? 0),
              alive: String(rider().alive),
            }}
          >{t`${props.race.names[rider().seat].name} ${standings().scores[index] ?? 0}`}</Phrase>
        )}
      </For>
      <Phrase
        purpose="metadata"
        testId={`${props.race.testId}-round`}
        dataSet={{
          round: String(standings().round),
          phase: standings().phase,
          target: String(standings().targetScore),
        }}
      >
        {standings().overtime
          ? t`Round ${standings().round} · lead by two`
          : t`Round ${standings().round} · first to ${standings().targetScore}`}
      </Phrase>
    </Supplement>
  );
}

function ArenaStatus(props: { race: TrailRaceProps; id: string }): JSX.Element {
  return (
    <Supplement purpose="description">
      <Narrative
        purpose="body"
        update="event"
        testId={`${props.race.testId}-status`}
        id={props.id}
        dataSet={{ steering: props.race.activity }}
      >
        <Show
          when={
            props.race.activity !== 'away' &&
            (props.race.state.phase === 'round-over' ||
              props.race.state.phase === 'completed')
          }
          fallback={props.race.guidance}
        >
          <Phrase purpose="instruction" testId={`${props.race.testId}-result`}>
            {props.race.report?.title}
          </Phrase>{' '}
          <Phrase purpose="annotation">{props.race.report?.detail}</Phrase>
        </Show>
      </Narrative>
    </Supplement>
  );
}

function gestureHint(wide: boolean, steering: boolean) {
  if (wide)
    return steering
      ? t`Drag to steer · Click a rider to follow or release`
      : t`Click a rider to follow or release`;
  return steering
    ? t`Swipe to steer · Tap a rider to follow or release`
    : t`Tap a rider to follow or release`;
}

/** Connect the race state to the controls and instructions for the current participant. */
export function TrailRace(props: TrailRaceProps): JSX.Element {
  const scoring = createScreenSlot(() => props.scoring);
  const cue = useUiCue();
  let review: HTMLDivElement | undefined;
  const reviewLabel = () => t`Review final score`;
  function showReview() {
    cue('choose');
    review?.focus({ preventScroll: true });
    review?.scrollIntoView({ block: 'start' });
  }
  return (
    <div class={styles['race']}>
      <div class={styles['stage']}>
        <RaceTrack
          {...props}
          reviewLink={
            <Show when={scoring.present()}>
              <Phrase purpose="metadata">
                <button
                  type="button"
                  class={styles['jump']}
                  onClick={showReview}
                >
                  {reviewLabel()}
                </button>
              </Phrase>
            </Show>
          }
        />
      </div>
      <Show when={scoring.present()}>
        <div
          ref={review}
          tabindex={-1}
          role="region"
          aria-label={reviewLabel()}
          onFocusIn={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target !== event.currentTarget
            )
              event.target.scrollIntoView({ block: 'nearest' });
          }}
        >
          {scoring.content()}
        </div>
      </Show>
    </div>
  );
}

function raceField(props: TrailRaceProps) {
  const width = createMemo(() => props.state.width);
  const height = createMemo(() => props.state.height);
  const round = createMemo(() => props.state.round);
  const canSteerHere = createMemo(() => props.controls.some(props.canSteer));
  const riders = createMemo(() => raceRiders(props));
  const collisions = createMemo(() => props.state, {
    equals: (a, b) => a.crashes === b.crashes && a.seats === b.seats,
  });
  const crashes = createMemo(() => trailCrashes(collisions()));
  return { width, height, round, canSteerHere, riders, crashes };
}

function RaceTrack(
  props: TrailRaceProps & { reviewLink: JSX.Element }
): JSX.Element {
  const instructionsId = createUniqueId();
  const statusId = createUniqueId();
  const descriptionId = createUniqueId();
  const mode = useLayoutMode();
  const plan = createMemo(() => racePlan(mode(), props.preferences.riderSize));
  const { width, height, round, canSteerHere, riders, crashes } =
    raceField(props);
  const controlled = createMemo(() =>
    props.controls.map((side) => ({ side, name: props.names[side].name }))
  );
  const steerable = (driver: Driver) => props.canSteer(driver.side);

  return (
    <Section purpose="workflow" testId={props.testId}>
      <RaceDescription
        race={props}
        description={descriptionId}
        status={statusId}
      />
      <TrailArena
        round={round()}
        touchRegions={touchRegionLabels(controlled(), steerable)}
        width={width()}
        height={height()}
        cells={props.state.trails}
        barriers={props.barriers}
        gates={props.gates}
        torus={props.torus}
        portals={props.portals}
        speedPads={props.speedPads}
        storm={props.storm}
        arcade={props.arcade}
        fadingCells={props.fadingCells}
        riders={riders()}
        crashes={crashes()}
        overlay={raceOverlay(props)}
        dimmed={props.activity === 'away'}
        enabled={canSteerHere()}
        onDirection={(heading, slot) => props.onSteer(slot, heading)}
        label={t`Light Cycles arena`}
        heads={plan().heads}
        camera={raceCamera(mode(), props.preferences.camera)}
        instructionsId={`${canSteerHere() ? instructionsId : statusId} ${descriptionId}`}
        testId={`${props.testId}-arena`}
      />
      <RaceInstructions
        reviewLink={props.reviewLink}
        replay={props.replay}
        controlled={controlled()}
        showKeys={plan().showKeys}
        steerable={steerable}
        testId={props.testId}
        id={instructionsId}
      />
    </Section>
  );
}

function RaceInstructions(props: {
  reviewLink: JSX.Element;
  replay: TrailRaceProps['replay'];
  controlled: readonly Driver[];
  showKeys: boolean;
  steerable: (rider: Driver) => boolean;
  id: string;
  testId: string;
}) {
  return (
    <>
      <div class={styles['hint']}>
        <Show
          when={!props.replay}
          fallback={<ReplaySlider replay={props.replay} />}
        >
          <Supplement purpose="instruction">
            {gestureHint(props.showKeys, props.controlled.length > 0)}
          </Supplement>
        </Show>
        {props.reviewLink}
      </div>
      <Show when={props.showKeys}>
        <SteeringKeys
          sides={props.controlled}
          steerable={props.steerable}
          testId={props.testId}
        />
      </Show>
      <Show when={props.controlled.some(props.steerable)}>
        <SteeringHint
          keys={props.showKeys}
          id={props.id}
          sides={props.controlled}
        />
      </Show>
    </>
  );
}

function RaceDescription(props: {
  race: TrailRaceProps;
  description: string;
  status: string;
}) {
  return (
    <>
      <Scores race={props.race} />
      <Supplement purpose="description">
        <Narrative
          purpose="body"
          testId={`${props.race.testId}-description`}
          id={props.description}
        >
          {props.race.description}
        </Narrative>
      </Supplement>
      <ArenaStatus id={props.status} race={props.race} />
    </>
  );
}

function raceRiders(race: TrailRaceProps) {
  return trailRiders(
    race.state,
    race.controls,
    race.names,
    race.preferences.turnPreview
  );
}

function raceOverlay(race: TrailRaceProps) {
  return race.activity === 'away' || race.state.phase === 'countdown'
    ? race.report
    : undefined;
}

function ReplaySlider(props: Pick<TrailRaceProps, 'replay'>) {
  const cue = useUiCue();
  return (
    <Show when={props.replay}>
      {(review) => (
        <label class={styles['review']}>
          <Trans>Round replay</Trans>
          <input
            type="range"
            min={0}
            max={review().max}
            value={review().value}
            aria-valuetext={
              review().value === review().max
                ? t`Final position`
                : t`Frame ${review().value + 1} of ${review().max}`
            }
            onChange={() => cue('tick')}
            onInput={(event) =>
              review().seek(event.currentTarget.valueAsNumber)
            }
          />
        </label>
      )}
    </Show>
  );
}
