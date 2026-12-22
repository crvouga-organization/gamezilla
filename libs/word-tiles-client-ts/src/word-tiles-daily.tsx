import { DEFAULT_LEXICON_KEY } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import { dailyWordTiles } from '@libs/word-tiles-shared-ts/word-tiles-seed-packs';
import { t } from '@lingui/core/macro';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createSignal, type ParentProps, Show } from 'solid-js';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { WordTilesDrill } from './word-tiles-drill';

export function DailyPractice(
  props: ParentProps<{ disabled: boolean; library: () => void }>
) {
  const clock = useClock();
  const [daily, setDaily] = createSignal<ReturnType<
    typeof dailyWordTiles
  > | null>(null);
  return (
    <Show
      when={daily()}
      fallback={
        <>
          <Show when={!props.disabled}>
            <Section purpose="boardControls">
              <Action
                purpose="alternative"
                label={t`Daily word puzzle`}
                run={() => setDaily(dailyWordTiles(clock.now()))}
              />
            </Section>
          </Show>
          {props.children}
        </>
      }
    >
      {(puzzle) => {
        const lexicon = useWordTilesLexicon(() => DEFAULT_LEXICON_KEY);
        return (
          <>
            <Section purpose="hint">
              <Narrative purpose="body">{t`Daily word puzzle · ${puzzle().title} · ${puzzle().difficulty}`}</Narrative>
            </Section>
            <WordTilesDrill
              definition={puzzle().definition}
              lexicon={lexicon}
              close={() => setDaily(null)}
              library={props.library}
            />
          </>
        );
      }}
    </Show>
  );
}
