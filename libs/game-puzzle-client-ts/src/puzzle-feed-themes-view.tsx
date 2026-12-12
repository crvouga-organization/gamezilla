import { Handles } from '@libs/test-ids-shared-ts/handles';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { SearchArt } from '@pkgs/ui-root-client-ts/illustration';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Field } from '@pkgs/ui-root-client-ts/semantic-field';
import { Subset } from '@pkgs/ui-root-client-ts/semantic-selection';
import { Empty } from '@pkgs/ui-root-client-ts/semantic-state';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import type {
  PuzzleFeedSettingsModel,
  PuzzleFeedThemes,
} from './puzzle-play-screen-model';

const NO_THEMES: PuzzleFeedThemes = { choices: [], label: (theme) => theme };

function matchingThemes(
  themes: PuzzleFeedThemes,
  query: string
): readonly string[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return themes.choices;
  return themes.choices.filter((theme) =>
    themes.label(theme).toLowerCase().includes(needle)
  );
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

function ChosenCount(props: { readonly count: number }): JSX.Element {
  return (
    <Narrative purpose="metadata">
      <Show when={props.count > 0} fallback={<Trans>Any theme</Trans>}>
        <Trans>{props.count} chosen</Trans>
      </Show>
    </Narrative>
  );
}

function ThemeOptions(props: {
  readonly feed: PuzzleFeedSettingsModel;
  readonly themes: Accessor<PuzzleFeedThemes>;
  readonly shown: Accessor<readonly string[]>;
  readonly chosen: Accessor<readonly string[]>;
}): JSX.Element {
  return (
    <Show
      when={props.shown().length > 0}
      fallback={
        <Empty
          scope="section"
          icon={SearchArt}
          title={<Trans>No matching themes</Trans>}
          body={<Trans>Try another word.</Trans>}
        />
      }
    >
      <Subset
        accessibleName={t`Themes`}
        options={props.shown().map((theme) => ({
          key: theme,
          label: props.themes().label(theme),
          testid: Handles.chessPuzzleFeedThemeOption(theme),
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
    <MenuSection title={<Trans>Themes</Trans>}>
      <StackVertical gap="lg" padding="md">
        <Field
          meaning="search"
          value={query()}
          onEdit={setQuery}
          placeholder={t`Search themes…`}
          accessibleName={t`Search themes…`}
          dataSet={{ testid: Handles.chessPuzzleFeedThemeSearch }}
        />
        <ChosenCount count={chosen().length} />
        <ThemeOptions
          feed={props.feed}
          themes={themes}
          shown={shown}
          chosen={chosen}
        />
      </StackVertical>
    </MenuSection>
  );
}
