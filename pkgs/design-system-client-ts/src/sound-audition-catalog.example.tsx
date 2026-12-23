import {
  inspectSemanticEvent,
  SEMANTIC_EVENT_IDS,
  SEMANTIC_SOUND_TIERS,
  type SemanticSoundDomain,
  type SemanticSoundTier,
} from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@pkgs/sounds-shared-ts/sounds.generated';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  AuditionBlock,
  TIER_BADGE_INTENT,
  type TriggerEventFn,
} from './sound-audition-sections.example';

type DomainFilter = 'all' | SemanticSoundDomain;
type TierFilter = 'all' | SemanticSoundTier;

const DOMAIN_SEGMENTS: readonly {
  readonly key: DomainFilter;
  readonly label: string;
}[] = [
  { key: 'all', label: 'All' },
  { key: 'ui', label: 'UI' },
  { key: 'game', label: 'Game' },
  { key: 'ambience', label: 'Ambience' },
];

const TIER_FILTERS: readonly TierFilter[] = ['all', ...SEMANTIC_SOUND_TIERS];

function EventCatalogRow(props: {
  readonly event: FeedbackEventId;
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
  readonly onPlayVariant: (id: SoundId, slot: number) => void;
}): JSX.Element {
  const info = () => inspectSemanticEvent(props.event, props.theme());
  const family = () => {
    const id = info().soundId;
    return id === null ? null : sounds.get(id);
  };
  const subtitle = () => {
    const data = info();
    const level =
      data.soundId === null
        ? 'silent'
        : `${data.soundId} · gain ${data.effectiveGain.toFixed(2)} (${data.effectiveRmsDb} dB)`;
    return `${data.spec.meaning} — ${level}`;
  };
  return (
    <AuditionBlock
      title={`${props.event} — ${info().spec.label}`}
      caption={subtitle()}
      badge={`${info().spec.tier} · ${info().spec.bus}`}
      badgeIntent={TIER_BADGE_INTENT[info().spec.tier]}
    >
      <Button
        cue="none"
        size="sm"
        variant="outline"
        title={info().soundId === null ? 'Check silent' : 'Play event'}
        onClick={() => props.onTriggerEvent(props.event)}
      />
      <Show when={family()?.id === 'motif.success.step' ? family() : null}>
        {(fam) => (
          <For each={fam().variants}>
            {(variant) => (
              <Button
                cue="none"
                size="sm"
                variant="ghost"
                title={`Step #${String(variant.slot)}`}
                onClick={() => props.onPlayVariant(fam().id, variant.slot)}
              />
            )}
          </For>
        )}
      </Show>
    </AuditionBlock>
  );
}

function CatalogFilterRows(props: {
  readonly domain: () => DomainFilter;
  readonly onDomainChange: (next: DomainFilter) => void;
  readonly tier: () => TierFilter;
  readonly onTierChange: (next: TierFilter) => void;
}): JSX.Element {
  return (
    <>
      <AuditionBlock
        title="Filter by domain"
        caption="Inspect UI interface events, gameplay effects, or ambience loops"
      >
        <For each={DOMAIN_SEGMENTS}>
          {(segment) => (
            <Button
              cue="none"
              size="sm"
              variant={props.domain() === segment.key ? 'solid' : 'outline'}
              title={segment.label}
              onClick={() => props.onDomainChange(segment.key)}
            />
          )}
        </For>
      </AuditionBlock>
      <AuditionBlock
        title="Filter by loudness tier"
        caption="Filter events by their assigned semantic tier"
      >
        <For each={TIER_FILTERS}>
          {(nextTier) => (
            <Button
              cue="none"
              size="sm"
              variant={props.tier() === nextTier ? 'solid' : 'outline'}
              title={nextTier}
              onClick={() => props.onTierChange(nextTier)}
            />
          )}
        </For>
      </AuditionBlock>
    </>
  );
}

export function CompleteCatalogSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
  readonly onPlayVariant: (id: SoundId, slot: number) => void;
}): JSX.Element {
  const [domain, setDomain] = createSignal<DomainFilter>('all');
  const [tier, setTier] = createSignal<TierFilter>('all');
  const filtered = createMemo(() =>
    SEMANTIC_EVENT_IDS.filter((event) => {
      const spec = inspectSemanticEvent(event, props.theme()).spec;
      if (domain() !== 'all' && spec.domain !== domain()) return false;
      if (tier() !== 'all' && spec.tier !== tier()) return false;
      return true;
    })
  );
  return (
    <MenuSection
      title="Complete semantic event catalog"
      footer={`Showing ${String(filtered().length)} of ${String(SEMANTIC_EVENT_IDS.length)} semantic events across ${String(sounds.ids.length)} audio families.`}
    >
      <CatalogFilterRows
        domain={domain}
        onDomainChange={setDomain}
        tier={tier}
        onTierChange={setTier}
      />
      <For each={filtered()}>
        {(event) => (
          <EventCatalogRow
            event={event}
            theme={props.theme}
            onTriggerEvent={props.onTriggerEvent}
            onPlayVariant={props.onPlayVariant}
          />
        )}
      </For>
    </MenuSection>
  );
}
