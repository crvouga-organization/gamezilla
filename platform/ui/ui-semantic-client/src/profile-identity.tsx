import { deferredModule } from '@platform/async-shared/deferred';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { createDisplayLoader } from '@platform/dinosaur-pet-client/renderer';
import {
  DinosaurDesigner as Designer,
  type DesignerProps,
  DinosaurFace as Face,
  DinosaurPet as Pet,
  type PetLabels,
  type PetProps,
  PetSettings,
} from '@platform/dinosaur-pet-client/solid';
import { useOptionalReducedMotion } from '@platform/ui-client/theme-context';
import './private-dinosaur.css';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { AvatarHero } from '@platform/ui-client/avatar-hero';
import { Combobox } from '@platform/ui-client/combobox';
import {
  HighlightedText,
  rangesOfMatch,
} from '@platform/ui-client/highlighted-text';
import { SquarePenIcon } from '@platform/ui-client/icons';
import type { ComboboxOption } from '@platform/ui-shared/combobox-types';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { type PortraitPurpose, portraitPolicy } from './content-policy';
import { Action, Activate } from './semantic-action';
import { Section } from './semantic-section';

/** Preview the portrait currently being considered. */
export function PortraitPreview(props: { children: JSX.Element }): JSX.Element {
  return (
    <AvatarHero size={portraitPolicy('editor')}>{props.children}</AvatarHero>
  );
}

import { Layer } from '@platform/ui-client/layer';

/** Identify whose portrait will change and provide the action that starts editing. */
export function EditPortrait(props: {
  name: string;
  onChange: () => void;
  children: JSX.Element;
  testId?: string;
}) {
  return (
    <Activate
      intent="edit-avatar"
      run={() => props.onChange()}
      name={props.name}
      testId={props.testId}
    >
      <Section purpose="unit">
        {props.children}
        <Layer inset="parent" align="end" justify="end" passThrough aria-hidden>
          <Section purpose="edit">
            <SquarePenIcon size="sm" />
          </Section>
        </Layer>
      </Section>
    </Activate>
  );
}

/** A person's name as a list row title, the typed part of it emphasised. */
export function MatchedParticipant(props: {
  readonly label: string;
  readonly query: string | undefined;
}): JSX.Element {
  const ranges = createMemo(() =>
    rangesOfMatch(props.label, props.query ?? '')
  );
  return (
    <Show when={ranges().length > 0} fallback={props.label}>
      <HighlightedText
        text={props.label}
        ranges={ranges()}
        variant="rowTitle"
        boldVariant="label"
        numberOfLines={1}
      />
    </Show>
  );
}

type Candidate = { id: string; name: string; searchText: string };

function MemberSearchTrigger(props: {
  readonly adding: boolean;
  readonly disabled: boolean;
  readonly expanded: boolean;
  readonly controls: string;
  readonly testId: string;
  readonly onPress: () => void;
}): JSX.Element {
  return (
    <Action
      scope="choice"
      purpose="alternative"
      task="invite"
      label={<Trans>Add person</Trans>}
      pending={props.adding}
      pendingLabel={<Trans>Adding…</Trans>}
      disabled={props.disabled}
      run={props.onPress}
      opens="dialog"
      expanded={props.expanded}
      controls={props.controls}
      dataSet={{ testid: props.testId }}
    />
  );
}

type MemberSearchProps<T extends Candidate> = {
  results: Pick<readonly T[], 'length' | 'at'>;
  onOpenChange?: ((open: boolean) => void) | undefined;
  query: string;
  change: (value: string) => void;
  select: (person: T) => void;
  portrait: (person: T, purpose: PortraitPurpose) => JSX.Element;
  state: 'searching' | 'adding' | 'ready';
  identify: (id: string) => string;
  testId: string;
  queryId: string;
};

function memberResults<T extends Candidate>(props: MemberSearchProps<T>) {
  const options = new WeakMap<T, ComboboxOption<number>>();
  return {
    get length() {
      return props.results.length;
    },
    at(index: number) {
      const person = props.results.at(index);
      if (!person) return undefined;
      const previous = options.get(person);
      if (previous?.value === index) return previous;
      const option = {
        value: index,
        label: person.name,
        get dataSet() {
          return { testid: props.identify(person.id) };
        },
        get preview() {
          return props.portrait(person, 'candidate');
        },
      };
      options.set(person, option);
      return option;
    },
  };
}

export function MemberSearch<T extends Candidate>(
  props: MemberSearchProps<T>
): JSX.Element {
  const { t } = useLingui();
  const results = memberResults(props);
  function select(index: number) {
    const member = props.results.at(index);
    if (member) props.select(member);
  }
  return (
    <Combobox
      label={t`Add person`}
      surfaceTitle={<Trans>Add person</Trans>}
      results={results}
      onOpenChange={props.onOpenChange}
      onValueChange={select}
      query={props.query}
      onQueryChange={props.change}
      placeholder={t`Search by username`}
      searchPlaceholder={t`Search by username`}
      loading={props.state === 'searching' && results.length === 0}
      disabled={props.state === 'adding'}
      emptyMessage={
        props.query.trim().length > 0 && props.state === 'ready' ? (
          <Trans>No people found</Trans>
        ) : undefined
      }
      renderTrigger={(trigger) => (
        <MemberSearchTrigger
          adding={props.state === 'adding'}
          disabled={trigger.disabled}
          expanded={trigger.expanded}
          controls={trigger.controls}
          testId={props.testId}
          onPress={trigger.onPress}
        />
      )}
      searchDataSet={{ testid: props.queryId }}
    />
  );
}

function useStyleLabels() {
  const { t } = useLingui();
  return {
    features: () => t`Shape`,
    personality: () => t`Personality`,
    easygoing: () => t`Easygoing`,
    bouncy: () => t`Bouncy`,
    shy: () => t`Shy`,
    proud: () => t`Proud`,
    style: () => t`Style`,
    soft: () => t`Soft`,
    classic: () => t`Classic`,
    bold: () => t`Bold`,
    species: () => t`Species`,
    raptor: () => t`Raptor`,
    dragon: () => t`Dragon`,
    stone: () => t`Stone`,
    pearl: () => t`Pearl`,
    ink: () => t`Ink`,
    ember: () => t`Ember`,
    eyes: () => t`Eyes`,
    umber: () => t`Onyx`,
    hazel: () => t`Amber`,
    jade: () => t`Jade`,
    ice: () => t`Ice`,
    violet: () => t`Violet`,
    ruby: () => t`Ruby`,
    calm: () => t`Calm`,
    fierce: () => t`Fierce`,
    scars: () => t`Scars`,
    beanie: () => t`Beanie`,
    horns: () => t`Horns`,
    armor: () => t`Armor`,
    backdrop: () => t`Backdrop`,
    mist: () => t`Mist`,
    dawn: () => t`Dawn`,
    dusk: () => t`Dusk`,
    lagoon: () => t`Lagoon`,
    orchid: () => t`Orchid`,
    lava: () => t`Lava`,
    night: () => t`Night`,
  };
}
function usePartLabels() {
  const { t } = useLingui();
  return {
    body: () => t`Body`,
    accent: () => t`Accent`,
    markings: () => t`Markings`,
    expression: () => t`Mood`,
    hat: () => t`Hat`,
    neck: () => t`Neckwear`,
    toy: () => t`Charm`,
    rex: () => t`T. rex`,
    triceratops: () => t`Triceratops`,
    stegosaurus: () => t`Stegosaurus`,
    brontosaurus: () => t`Brontosaurus`,
    mint: () => t`Mint`,
    sky: () => t`Sky`,
    lilac: () => t`Lilac`,
    peach: () => t`Peach`,
    berry: () => t`Berry`,
    honey: () => t`Honey`,
    forest: () => t`Forest`,
    ocean: () => t`Ocean`,
    plain: () => t`Plain`,
    dots: () => t`Freckles`,
    stripes: () => t`Stripes`,
    heartPatch: () => t`Hearts`,
    stars: () => t`Stars`,
    happy: () => t`Happy`,
    wink: () => t`Wink`,
    sleepy: () => t`Sleepy`,
    excited: () => t`Excited`,
    curious: () => t`Curious`,
    none: () => t`None`,
    sprout: () => t`Sprout`,
    crown: () => t`Crown`,
    party: () => t`Party hat`,
    flower: () => t`Flower`,
    cap: () => t`Cap`,
    scarf: () => t`Scarf`,
    bow: () => t`Bow tie`,
    bell: () => t`Bell`,
    bandana: () => t`Bandana`,
    balloon: () => t`Balloon`,
    star: () => t`Star`,
    leaf: () => t`Leaf`,
    heart: () => t`Heart`,
    die: () => t`Die`,
  };
}
function usePetLabels(): PetLabels {
  const { t } = useLingui();
  return {
    ...useStyleLabels(),
    ...usePartLabels(),
    customize: () => t`Customize`,
    nextPreset: () => t`Next preset`,
    shuffle: () => t`Shuffle`,
    zoomOut: () => t`Zoom out`,
    resetView: () => t`Reset view`,
    zoomIn: () => t`Zoom in`,
    wave: () => t`Wave`,
    walk: () => t`Walk`,
    play: () => t`Play`,
    dance: () => t`Dance`,
    rest: () => t`Rest`,
    celebrate: () => t`Cheer`,
    poses: () => t`Poses and zoom`,
    preview: () => t`2D preview`,
    retry: () => t`Try 3D`,
    flat: () => t`Use 2D`,
    drag: () => t`Drag to turn · Tap to pet`,
    unavailable: () => t`3D unavailable · Tap to pet`,
    tap: () => t`2D preview · Tap to pet`,
    headSize: () => t`Head size`,
    build: () => t`Body width`,
    eyeGap: () => t`Eye spacing`,
    eyeSize: () => t`Eye size`,
    eyeHeight: () => t`Eye height`,
    eyeTilt: () => t`Eye tilt`,
    browAngle: () => t`Brow angle`,
    browHeight: () => t`Brow height`,
    snoutWidth: () => t`Snout width`,
    snoutHeight: () => t`Snout height`,
    snoutLength: () => t`Snout length`,
    hornSize: () => t`Horn length`,
    crestSize: () => t`Crest size`,
    tailLength: () => t`Tail length`,
  };
}

const loadDisplay = createDisplayLoader(deferredModule);

export function DinosaurFace(props: Parameters<typeof Face>[0]): JSX.Element {
  const reducedMotion = useOptionalReducedMotion();
  return (
    <PetSettings
      value={{ reducedMotion, loadDisplay, visibility: webPageLifecycle }}
    >
      <Face {...props} />
    </PetSettings>
  );
}

function DinosaurSettings(props: { children: JSX.Element }): JSX.Element {
  const labels = usePetLabels();
  const reducedMotion = useOptionalReducedMotion();
  return (
    <PetSettings
      value={{
        labels,
        reducedMotion,
        loadDisplay,
        visibility: webPageLifecycle,
      }}
    >
      {props.children}
    </PetSettings>
  );
}
export function DinosaurPet(props: PetProps): JSX.Element {
  return (
    <DinosaurSettings>
      <Pet {...props} />
    </DinosaurSettings>
  );
}
export function DinosaurDesigner(props: DesignerProps): JSX.Element {
  return (
    <DinosaurSettings>
      <Designer {...props} />
    </DinosaurSettings>
  );
}
