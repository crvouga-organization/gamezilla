import {
  inspectSemanticEvent,
  SEMANTIC_EVENT_IDS,
  SEMANTIC_SOUND_TIERS,
  SEMANTIC_TIER_SPECS,
  type SemanticSoundDomain,
  type SemanticSoundTier,
  semanticSpecFor,
} from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@pkgs/sounds-shared-ts/sounds.generated';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { TriggerEventFn } from './sound-audition-sections.example';

function isDomainFilter(value: string): value is 'all' | SemanticSoundDomain {
  return (
    value === 'all' ||
    value === 'ui' ||
    value === 'game' ||
    value === 'ambience'
  );
}

function CatalogEventRow(props: {
  readonly event: FeedbackEventId;
  readonly theme: () => SoundThemeId;
  readonly triggerEvent: TriggerEventFn;
  readonly onPlayVariant: (id: SoundId, slot: number) => void;
}): JSX.Element {
  const info = () => inspectSemanticEvent(props.event, props.theme());
  const family = () => {
    const soundId = info().soundId;
    return soundId === null ? null : sounds.get(soundId);
  };
  const soundSummary = () =>
    info().soundId === null
      ? 'silent'
      : `${info().soundId} · eff=${info().effectiveGain.toFixed(2)} (${String(info().effectiveRmsDb)} dB)`;
  return (
    <MenuRow
      title={`${props.event} — ${info().spec.label}`}
      caption={`${info().spec.tier} · bus:${info().spec.bus} · ${info().spec.category} · ${soundSummary()} — ${info().spec.meaning}`}
      trailing={
        <div class="flex flex-wrap items-center gap-1">
          <Button
            cue="none"
            size="sm"
            intent={info().soundId === null ? 'neutral' : 'primary'}
            title={info().soundId === null ? 'Check silent' : 'Play'}
            onClick={() => props.triggerEvent(props.event)}
          />
          <Show when={family()}>
            {(fam) => (
              <Show when={fam().variants.length > 1}>
                <For each={fam().variants}>
                  {(variant) => (
                    <Button
                      cue="none"
                      size="sm"
                      title={`#${String(variant.slot)}`}
                      onClick={() =>
                        props.onPlayVariant(fam().id, variant.slot)
                      }
                    />
                  )}
                </For>
              </Show>
            )}
          </Show>
        </div>
      }
    />
  );
}

function CatalogFilterRows(props: {
  readonly domain: () => 'all' | SemanticSoundDomain;
  readonly onDomain: (next: 'all' | SemanticSoundDomain) => void;
  readonly tier: () => 'all' | SemanticSoundTier;
  readonly onTier: (next: 'all' | SemanticSoundTier) => void;
}): JSX.Element {
  return (
    <>
      <MenuRow
        title="Filter by domain"
        caption="Inspect Interface, Gameplay, or Ambience semantic bindings"
        trailing={
          <SegmentedControl
            aria-label="Filter by domain"
            selected={props.domain()}
            onSelect={(next) => {
              if (isDomainFilter(next)) props.onDomain(next);
            }}
            segments={[
              { key: 'all', label: 'All' },
              { key: 'ui', label: 'UI' },
              { key: 'game', label: 'Game' },
              { key: 'ambience', label: 'Ambience' },
            ]}
          />
        }
      />
      <MenuRow
        title="Filter by semantic tier"
        caption="Compare every cue sharing a loudness tier"
        trailing={
          <div class="flex flex-wrap gap-1">
            <Button
              cue="none"
              size="sm"
              intent={props.tier() === 'all' ? 'primary' : 'neutral'}
              title="All"
              onClick={() => props.onTier('all')}
            />
            <For each={SEMANTIC_SOUND_TIERS}>
              {(item) => (
                <Button
                  cue="none"
                  size="sm"
                  intent={props.tier() === item ? 'primary' : 'neutral'}
                  title={SEMANTIC_TIER_SPECS[item].label}
                  onClick={() => props.onTier(item)}
                />
              )}
            </For>
          </div>
        }
      />
    </>
  );
}

export function CompleteCatalogSection(props: {
  readonly theme: () => SoundThemeId;
  readonly triggerEvent: TriggerEventFn;
  readonly onPlayVariant: (id: SoundId, slot: number) => void;
}): JSX.Element {
  const [domain, setDomain] = createSignal<'all' | SemanticSoundDomain>('all');
  const [tier, setTier] = createSignal<'all' | SemanticSoundTier>('all');
  const filtered = createMemo(() =>
    SEMANTIC_EVENT_IDS.filter((event) => {
      const spec = semanticSpecFor(event);
      if (domain() !== 'all' && spec.domain !== domain()) return false;
      if (tier() !== 'all' && spec.tier !== tier()) return false;
      return true;
    })
  );
  return (
    <MenuSection
      title={`Semantic Event Catalog (${String(filtered().length)} / ${String(SEMANTIC_EVENT_IDS.length)})`}
      description={`${String(sounds.ids.length)} mastered sound families mapped exhaustively across all UI, Game, and Ambience events.`}
    >
      <CatalogFilterRows
        domain={domain}
        onDomain={setDomain}
        tier={tier}
        onTier={setTier}
      />
      <For each={filtered()}>
        {(event) => (
          <CatalogEventRow
            event={event}
            theme={props.theme}
            triggerEvent={props.triggerEvent}
            onPlayVariant={props.onPlayVariant}
          />
        )}
      </For>
    </MenuSection>
  );
}
