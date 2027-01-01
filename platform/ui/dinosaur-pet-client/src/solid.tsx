import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, For, Show } from 'solid-js';
import {
  choices,
  type DinosaurParts,
  nextPreset,
  partKeys,
  shuffleLook,
} from './catalog';
import { DinosaurOptions, DinosaurPet, type PetProps } from './pet';
import styles from './pet.module.css';
import { usePetSettings } from './settings';

type Category = keyof DinosaurParts;
export type DesignerActions = { next: () => void; shuffle: () => void };
export type PartSelection = {
  options: Accessor<{ key: Category; label: string; testid: string }[]>;
  value: Accessor<Category>;
  change: (key: Category) => void;
};
export type DesignerProps = {
  accessibleName: string;
  look: DinosaurParts;
  change: (look: DinosaurParts) => void;
  disabled?: boolean | undefined;
  random?: (() => number) | undefined;
  actions?: (controls: DesignerActions) => JSX.Element;
  parts?: (selection: PartSelection) => JSX.Element;
  studioDetails?: PetProps['studioDetails'];
};

function Actions(p: { designer: DesignerProps }): JSX.Element {
  const { label } = usePetSettings();
  let seed = 923;
  const draw = () => {
    if (p.designer.random) return p.designer.random();
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const next = () => p.designer.change(nextPreset(p.designer.look));
  const shuffle = () => p.designer.change(shuffleLook(draw));
  return (
    <Show
      keyed
      when={p.designer.actions}
      fallback={
        <div class={styles['presets']}>
          <button
            type="button"
            class={styles['button']}
            disabled={p.designer.disabled}
            onClick={next}
          >
            <span class={styles['move']}>{label('nextPreset')}</span>
          </button>
          <button
            type="button"
            class={styles['button']}
            disabled={p.designer.disabled}
            onClick={shuffle}
          >
            <span class={styles['move']}>{label('shuffle')}</span>
          </button>
        </div>
      }
    >
      {(actions) => actions({ next, shuffle })}
    </Show>
  );
}

function Categories(p: {
  designer: DesignerProps;
  selection: PartSelection;
}): JSX.Element {
  const { label } = usePetSettings();
  return (
    <Show
      keyed
      when={p.designer.parts}
      fallback={
        <select
          class={styles['category']}
          aria-label={label('customize')}
          disabled={p.designer.disabled}
          value={p.selection.value()}
          onChange={(event) => {
            const item = p.selection
              .options()
              .find(({ key }) => key === event.currentTarget.value);
            if (item) p.selection.change(item.key);
          }}
        >
          <For each={p.selection.options()} keyed={(item) => item.key}>
            {(item) => <option value={item().key}>{item().label}</option>}
          </For>
        </select>
      }
    >
      {(parts) => parts(p.selection)}
    </Show>
  );
}

const categories: readonly Category[] = [...partKeys, 'features'];
/**
 * Controlled Solid editor with English defaults. The host owns the draft,
 * persistence and access policy. Supply PetSettings to localize controls.
 *
 * @example
 * const [look, change] = createSignal(NEUTRAL_DINOSAUR);
 * <DinosaurDesigner accessibleName="Pet Rowan" look={look()} change={change} />
 */
export function DinosaurDesigner(props: DesignerProps): JSX.Element {
  const { label } = usePetSettings();
  const [part, select] = createSignal<Category>('style');
  const category = () => {
    const key = part();
    return key === 'features' ? 'style' : key;
  };
  const options = () =>
    categories.map((key) => ({
      key,
      label:
        props.studioDetails && key !== 'features'
          ? [label(key), label(props.look[key])].join(' · ')
          : label(key),
      testid: 'pet-part-' + key,
    }));
  const samples = () =>
    choices[category()].map((key) => ({
      key,
      label: label(key),
      testid: 'pet-' + part() + '-' + key,
    }));
  return (
    <DinosaurPet
      look={props.look}
      disabled={props.disabled}
      accessibleName={[
        props.accessibleName,
        label(props.look.style),
        label(props.look.species),
        label(props.look.body),
        label(props.look.expression),
      ].join(', ')}
      testId="pet-preview"
      studioDetails={props.studioDetails}
      tune={part() === 'features' ? props.change : undefined}
      controls={<Actions designer={props} />}
    >
      <Categories
        designer={props}
        selection={{ options, value: part, change: select }}
      />
      <Show when={part() !== 'features'}>
        <DinosaurOptions
          name={label(part())}
          part={category()}
          look={props.look}
          options={samples()}
          disabled={props.disabled}
          change={(value) => props.change({ ...props.look, [part()]: value })}
        />
      </Show>
    </DinosaurPet>
  );
}

export type { DinosaurParts, Features } from './catalog';
export type { Activity, Encounter, Performance } from './performance';
export {
  DinosaurFace,
  DinosaurIllustration,
  DinosaurOptions,
  DinosaurPet,
  type PetProps,
} from './pet';
export type { Status, View } from './renderer';
export { type PetLabels, PetSettings } from './settings';
