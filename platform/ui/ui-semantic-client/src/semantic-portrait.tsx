import { deferredModule } from '@platform/async-shared/deferred';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { createDisplayLoader } from '@platform/dinosaur-pet-client/renderer';
import {
  DinosaurDesigner as Designer,
  type DesignerProps,
  type DinosaurParts,
  DinosaurFace as Face,
  DinosaurPet as Pet,
  type PetLabels,
  type PetProps,
  PetSettings,
} from '@platform/dinosaur-pet-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Avatar } from '@platform/ui-client/avatar';
import { AvatarHero } from '@platform/ui-client/avatar-hero';
import { SquarePenIcon } from '@platform/ui-client/icons';
import { Layer } from '@platform/ui-client/layer';
import { useOptionalReducedMotion } from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';
import { type PortraitPurpose, portraitPolicy } from './content-policy';
import { Activate } from './semantic-action';
import { Section } from './semantic-section';
import './private-dinosaur.css';

export type { DinosaurParts };

/** Preview the portrait currently being considered. */
export function PortraitPreview(props: { children: JSX.Element }): JSX.Element {
  return (
    <AvatarHero size={portraitPolicy('editor')}>{props.children}</AvatarHero>
  );
}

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

/** Shows a player's dinosaur at the size and level of motion suited to the surface. */
export function DinosaurPortrait(props: {
  purpose: PortraitPurpose;
  look: DinosaurParts;
}): JSX.Element {
  return (
    <Avatar
      kind="person"
      size={portraitPolicy(props.purpose)}
      artwork={
        <DinosaurFace
          model={props.purpose === 'profile' ? 'portrait' : undefined}
          look={props.look}
        />
      }
    />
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
