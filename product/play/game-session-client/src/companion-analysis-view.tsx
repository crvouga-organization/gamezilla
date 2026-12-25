import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import {
  type AnalysisLine,
  type AnalysisSource,
  createAnalysisLine,
  type VariationEntry,
} from './companion-analysis';
import type { CompanionReview } from './companion-review-view';

const PracticeBoard = deferredComponent(
  () => import('./companion-analysis-board'),
  'PracticeBoard',
  { fallback: () => <Loading scope="section" /> }
);

type AnalysisProps = {
  readonly review: CompanionReview;
  readonly source: AnalysisSource;
  readonly ply: number;
};

function useAnalysisLines(props: AnalysisProps) {
  const lines = new Map<number, AnalysisLine>();
  const [flipped, setFlipped] = createSignal(false);
  const [opened, setOpened] = createSignal<{
    index: number;
    line: AnalysisLine;
  } | null>(null);
  const show = (index: number, saved?: VariationEntry) => {
    const line =
      lines.get(index) ??
      createAnalysisLine(
        props.source,
        index,
        () => props.review.verdicts[index]?.better ?? null
      );
    if (!line) return false;
    if (saved && !line.restore(saved)) return false;
    lines.set(index, line);
    setOpened({ index, line });
    return true;
  };
  const open = () => {
    show(Math.min(props.ply, props.source.moves.length - 1));
  };
  const restore = (entry: VariationEntry) => show(entry.index, entry);
  return { open, restore, opened, setOpened, flipped, setFlipped };
}

export function CompanionAnalysis(props: AnalysisProps): JSX.Element {
  const { open, restore, opened, setOpened, flipped, setFlipped } =
    useAnalysisLines(props);
  return (
    <>
      <Action
        purpose="alternative"
        label={<Trans>Analyze line</Trans>}
        opens="dialog"
        run={open}
        dataSet={{ testid: 'companion-analysis-open' }}
      />
      <Show when={opened()} keyed>
        {({ index, line }) => {
          onCleanup(line.cancelSuggestion);
          return (
            <Surface
              purpose="review"
              title={<Trans>Analyze line</Trans>}
              visible
              onClose={() => setOpened(null)}
              closeDataSet={{ testid: 'companion-analysis-close' }}
            >
              <Section purpose="workflow">
                <PracticeBoard
                  restore={restore}
                  original={line}
                  rootSide={
                    props.review.verdicts[index]?.side ?? line.initialSide
                  }
                  flipped={flipped()}
                  onFlip={() => setFlipped((value) => !value)}
                />
              </Section>
            </Surface>
          );
        }}
      </Show>
    </>
  );
}
