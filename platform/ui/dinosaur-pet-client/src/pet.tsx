import './tokens.css';
import type { JSX } from '@solidjs/web';
import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { DinosaurArtwork } from './artwork';
import type { DinosaurParts } from './catalog';
import { FineTune, MotionControls, usePerformance } from './controls';
import { colors } from './create-icon';
import { DinosaurModel, DinosaurThumbnail, Preview3D } from './model';
import optionStyles from './options.module.css';
import type { Performance } from './performance';
import styles from './pet.module.css';
import type { Status, View } from './renderer';
import { usePetSettings } from './settings';

/**
 * Renders a decorative SVG of the current look and pose. Provide an accessible
 * name on the enclosing control or image.
 */
export function DinosaurIllustration(props: {
  cue?: Performance | undefined;
  look: DinosaurParts;
  fullBody?: boolean;
  delighted?: boolean | undefined;
}): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      data-dinosaur-root=""
      viewBox="0 0 320 320"
      width="100%"
      height="100%"
      data-dinosaur={props.look.species}
      data-style={props.look.style}
    >
      <DinosaurArtwork
        fullBody={props.fullBody === true}
        cue={props.cue}
        look={props.look}
        delighted={props.delighted === true}
      />
    </svg>
  );
}
/**
 * Shows a still portrait by default. Choose a portrait or full pet model for
 * motion with the same illustrated fallback.
 */
export function DinosaurFace(props: {
  cue?: Performance | undefined;
  onReady?: ((ready: boolean) => void) | undefined;
  view?: View | undefined;
  onStatus?: ((status: Status) => void) | undefined;
  model?: 'portrait' | 'pet' | undefined;
  look: DinosaurParts;
  delighted?: boolean;
}): JSX.Element {
  const fallback = () => (
    <DinosaurIllustration
      fullBody={props.model === 'pet'}
      cue={props.cue}
      look={props.look}
      delighted={props.delighted}
    />
  );
  return (
    <Show
      when={props.model}
      fallback={
        <DinosaurThumbnail look={props.look}>{fallback()}</DinosaurThumbnail>
      }
    >
      <DinosaurModel
        cue={props.cue}
        onReady={props.onReady}
        view={props.view}
        onStatus={props.onStatus}
        portrait={props.model === 'portrait'}
        look={props.look}
        happy={props.delighted === true}
      >
        {fallback()}
      </DinosaurModel>
    </Show>
  );
}

export type PetProps = {
  performance?: Performance | undefined;
  partner?: DinosaurParts | undefined;
  look: DinosaurParts;
  accessibleName: string;
  compact?: boolean;
  disabled?: boolean | undefined;
  controls?: JSX.Element;
  /** In the full studio, put choices first and follow the tools with these fields. */
  studioDetails?: (() => JSX.Element) | undefined;
  tune?: ((look: DinosaurParts) => void) | undefined;
  children?: JSX.Element;
  testId?: string;
};
function FeaturePanel(props: PetProps): JSX.Element {
  return (
    <Show when={props.children}>
      {(panel) => (
        <div class={styles['panel']}>
          {panel()}
          <Show when={props.tune}>
            {(tune) => (
              <FineTune
                disabled={props.disabled}
                look={props.look}
                change={tune()}
              />
            )}
          </Show>
        </div>
      )}
    </Show>
  );
}

function PetHint(props: { id: string; status: Status }): JSX.Element {
  const { label } = usePetSettings();
  const live = () => props.status === 'live';
  return (
    <span id={props.id} class={styles['hint']}>
      <span aria-hidden={live() ? 'false' : 'true'}>{label('drag')}</span>
      <span aria-hidden={live() ? 'true' : 'false'}>
        {props.status === 'unavailable' || props.status === 'unsupported'
          ? label('unavailable')
          : label('tap')}
      </span>
    </span>
  );
}

function usePetReaction(props: PetProps) {
  const director = usePerformance();
  const [petted, respond] = createSignal<DinosaurParts | null>(null);
  const delighted = () => petted() === props.look;
  function pet() {
    director.play('pet');
    respond(delighted() ? null : props.look);
  }
  return { director, delighted, pet };
}

function PetEditor(props: {
  pet: PetProps;
  live: boolean;
  children: JSX.Element;
}): JSX.Element {
  const panel = () => (
    <Preview3D value={() => props.live}>
      <FeaturePanel {...props.pet} />
    </Preview3D>
  );
  return (
    <div class={styles['editor']}>
      <Show when={props.pet.studioDetails}>{panel()}</Show>
      <div class={styles['tools']}>
        <Show when={props.pet.studioDetails}>
          <div class={styles['history']}>{props.pet.controls}</div>
        </Show>
        {props.children}
        <Show when={!props.pet.studioDetails}>{props.pet.controls}</Show>
      </div>
      <Show keyed when={props.pet.studioDetails} fallback={panel()}>
        {(details) => <div class={styles['details']}>{details()}</div>}
      </Show>
    </div>
  );
}

const keepStudioFocus: JSX.EventHandler<HTMLDivElement, FocusEvent> = (
  event
) => {
  const { target, currentTarget: studio } = event;
  if (event.relatedTarget !== null || !(target instanceof HTMLElement)) return;
  const previousPath = event.composedPath();
  queueMicrotask(() => {
    const page = target.ownerDocument;
    if (
      !target.isConnected ||
      !studio.contains(target) ||
      page.activeElement !== page.body
    )
      return;
    const layoutChanged = previousPath.some(
      (node) => node instanceof Element && !node.isConnected
    );
    if (layoutChanged) target.focus();
  });
};

function Turntable(props: PetProps): JSX.Element {
  const { director, delighted, pet } = usePetReaction(props);
  const { reducedMotion } = usePetSettings();
  const [view, setView] = createSignal<View>({ preference: 'auto' });
  const [status, setStatus] = createSignal<Status>('loading');
  const hintId = createUniqueId();
  return (
    <div
      class={styles['turntable']}
      data-studio={props.studioDetails ? 'true' : undefined}
      onFocusOut={(event) => {
        if (props.studioDetails) keepStudioFocus(event);
      }}
    >
      <div class={styles['viewfinder']}>
        <button
          type="button"
          class={styles['button']}
          aria-label={props.accessibleName}
          aria-describedby={hintId}
          aria-pressed={delighted() ? 'true' : 'false'}
          data-testid={props.testId}
          data-species={props.look.species}
          data-body={props.look.body}
          data-style={props.look.style}
          onClick={pet}
        >
          <span
            class={styles['portrait']}
            data-reduced-motion={reducedMotion?.() ? 'true' : 'false'}
            data-compact={props.compact ? 'true' : 'false'}
            data-delighted={delighted() ? 'true' : 'false'}
          >
            <DinosaurFace
              model="pet"
              cue={props.performance ?? director.cue()}
              view={view()}
              onStatus={setStatus}
              look={props.look}
              delighted={delighted()}
            />
          </span>
        </button>
        <PetHint id={hintId} status={status()} />
      </div>
      <PetEditor pet={props} live={status() === 'live'}>
        <Show when={!props.compact}>
          <MotionControls
            director={director}
            status={status()}
            change={setView}
          />
        </Show>
      </PetEditor>
    </div>
  );
}
function Pair(props: PetProps & { partner: DinosaurParts }): JSX.Element {
  const action = () => props.performance?.action ?? 'idle';
  return (
    <div
      class={styles['pair']}
      role="img"
      aria-label={props.accessibleName}
      data-testid={props.testId}
      data-activity={action()}
      data-encounter={props.performance?.encounter ?? 'quiet'}
      data-first={props.look.personality}
      data-second={props.partner.personality}
    >
      <DinosaurFace
        model="pet"
        look={props.look}
        cue={{
          ...props.performance,
          action: action(),
          facing: 0.98,
          other: props.partner.personality,
        }}
      />
      <DinosaurFace
        model="pet"
        look={props.partner}
        cue={{
          ...props.performance,
          action: action(),
          facing: -0.98,
          other: props.look.personality,
        }}
      />
    </div>
  );
}
/**
 * Shows an interactive pet or a pair performing together. The accessible name
 * describes the button or both dinosaurs in the scene.
 */
export function DinosaurPet(props: PetProps): JSX.Element {
  return (
    <div
      data-dinosaur-root=""
      class={styles['workshop']}
      data-compact={props.compact ? 'true' : 'false'}
    >
      <div class={styles['columns']}>
        <Show when={props.partner} fallback={<Turntable {...props} />}>
          {(other) => <Pair {...props} partner={other()} />}
        </Show>
      </div>
    </div>
  );
}

type Picker<K extends Exclude<keyof DinosaurParts, 'features'>> = {
  part: K;
  name: string;
  look: DinosaurParts;
  options: readonly { key: DinosaurParts[K]; label: string; testid: string }[];
  change: (key: DinosaurParts[K]) => void;
  disabled?: boolean | undefined;
};

function Sample<K extends Exclude<keyof DinosaurParts, 'features'>>(props: {
  picker: Picker<K>;
  value: DinosaurParts[K];
}): JSX.Element {
  const part = () => props.picker.part;
  const look = () => ({ ...props.picker.look, [part()]: props.value });
  return (
    <span class={optionStyles['sample']}>
      <Show
        when={part() === 'body' || part() === 'accent'}
        fallback={<DinosaurFace look={look()} />}
      >
        <svg aria-hidden="true" viewBox="0 0 48 48" width="100%" height="100%">
          <circle
            cx="24"
            cy="24"
            r="21"
            fill={colors[part() === 'body' ? look().body : look().accent]}
            stroke="currentColor"
            stroke-width="1.5"
          />
          <path
            d="M11 19Q13 12 20 11"
            stroke="var(--dino-white)"
            stroke-width="4"
            opacity=".72"
            fill="none"
            stroke-linecap="round"
          />
        </svg>
      </Show>
    </span>
  );
}

/**
 * Shows a named radio group for one part. The parent applies the selected
 * value to the look and supplies the updated selection.
 */
export function DinosaurOptions<
  K extends Exclude<keyof DinosaurParts, 'features'>,
>(props: Picker<K>): JSX.Element {
  const group = createUniqueId();
  return (
    <div
      data-dinosaur-root=""
      role="radiogroup"
      data-part={props.part}
      class={optionStyles['grid']}
      aria-label={props.name}
    >
      <For each={props.options} keyed={(item) => item.key}>
        {(item) => (
          <label class={optionStyles['tile']}>
            <input
              type="radio"
              name={group}
              checked={props.look[props.part] === item().key}
              disabled={props.disabled}
              data-testid={item().testid}
              value={item().key}
              onChange={() => {
                if (!props.disabled) props.change(item().key);
              }}
            />
            <Sample picker={props} value={item().key} />
            <span>{item().label}</span>
          </label>
        )}
      </For>
    </div>
  );
}
