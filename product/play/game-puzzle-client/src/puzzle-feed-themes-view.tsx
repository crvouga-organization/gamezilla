import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Subset } from '@platform/ui-semantic-client/semantic-selection';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { PuzzleThemes } from '@product/game-ui-client/game-menu-screen';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import type {
  PuzzleFeedSettingsModel,
  PuzzleFeedThemes,
} from './puzzle-feed-play-screen-model';
import { puzzleSearch } from './puzzle-search';

const NO_THEMES: PuzzleFeedThemes = { choices: [], label: (theme) => theme };

function matchingThemes(
  themes: PuzzleFeedThemes,
  query: string
): readonly string[] {
  const matches = puzzleSearch(query);
  return matches
    ? themes.choices.filter((theme) => matches(themes.label(theme)))
    : themes.choices;
}

function mergeChosen(
  themes: PuzzleFeedThemes,
  args: {
    readonly chosen: readonly string[];
    readonly shown: readonly string[];
    readonly shownChosen: readonly string[];
  }
): string[] {
  const hidden = args.chosen.filter((theme) => !args.shown.includes(theme));
  const next = new Set([...hidden, ...args.shownChosen]);
  return themes.choices.filter((theme) => next.has(theme));
}

function ThemeOptions(props: {
  readonly feed: PuzzleFeedSettingsModel;
  readonly themes: Accessor<PuzzleFeedThemes>;
  readonly shown: Accessor<readonly string[]>;
  readonly chosen: Accessor<readonly string[]>;
  readonly clearSearch: () => void;
}): JSX.Element {
  return (
    <Show
      when={props.shown().length > 0}
      fallback={
        <Empty
          scope="section"
          subject="search"
          announce
          title={<Trans>No matching themes</Trans>}
          body={<Trans>Try another word.</Trans>}
          action={
            props.themes().choices.length > 0
              ? { label: t`Clear search`, onClick: props.clearSearch }
              : undefined
          }
        />
      }
    >
      <Subset
        accessibleName={t`Themes`}
        options={props.shown().map((theme) => ({
          key: theme,
          label: props.themes().label(theme),
          testid: Handles.puzzleFeedThemeOption(theme),
        }))}
        value={props.chosen()}
        change={(shownChosen) =>
          props.feed.onChange({
            themes: mergeChosen(props.themes(), {
              chosen: props.chosen(),
              shown: props.shown(),
              shownChosen,
            }),
          })
        }
      />
    </Show>
  );
}

/**
 * The themes the feed is narrowed to; none means every theme. A search
 * narrows the list and a theme toggles.
 */
export function PuzzleFeedThemesView(props: {
  readonly feed: PuzzleFeedSettingsModel;
}): JSX.Element {
  const [query, setQuery] = createSignal('');
  const themes = (): PuzzleFeedThemes => props.feed.themes ?? NO_THEMES;
  const shown = createMemo(() => matchingThemes(themes(), query()));
  const chosen = (): readonly string[] =>
    props.feed.config.themes.filter((theme) =>
      themes().choices.includes(theme)
    );
  return (
    <PuzzleThemes selected={chosen().length}>
      <Section purpose="topics">
        <Show when={themes().choices.some((key) => key.startsWith('tag:'))}>
          <Details
            purpose="help"
            title={t`Combining openings and themes`}
            toggleTestId="puzzle-theme-help"
          >
            <Narrative purpose="metadata">
              <Trans>
                Search for an opening or a theme. Choose both to practise that
                theme in those openings.
              </Trans>
            </Narrative>
          </Details>
        </Show>
        <Field
          meaning="search"
          value={query()}
          onEdit={setQuery}
          placeholder={t`Search themes…`}
          accessibleName={t`Search themes…`}
          dataSet={{ testid: Handles.puzzleFeedThemeSearch }}
        />

        <ThemeOptions
          feed={props.feed}
          themes={themes}
          shown={shown}
          chosen={chosen}
          clearSearch={() => setQuery('')}
        />
      </Section>
    </PuzzleThemes>
  );
}
