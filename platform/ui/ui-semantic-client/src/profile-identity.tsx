import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { AvatarHero } from '@platform/ui-client/avatar-hero';
import { Combobox } from '@platform/ui-client/combobox';
import {
  HighlightedText,
  rangesOfMatch,
} from '@platform/ui-client/highlighted-text';
import { SquarePenIcon } from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { portraitPolicy } from './content-policy';
import { Action, Activate } from './semantic-action';
import type { PortraitPurpose } from './semantic-identity';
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

export function MemberSearch<T extends Candidate>(props: {
  results: readonly T[];
  query: string;
  change: (value: string) => void;
  select: (person: T) => void;
  portrait: (person: T, purpose: PortraitPurpose) => JSX.Element;
  state: 'searching' | 'adding' | 'ready';
  identify: (id: string) => string;
  testId: string;
  queryId: string;
}): JSX.Element {
  const { t } = useLingui();
  const options = createMemo(() =>
    props.results.map((person) => ({
      value: person.id,
      label: person.name,
      searchText: person.searchText,
      dataSet: { testid: props.identify(person.id) },
      get preview() {
        return props.portrait(person, 'candidate');
      },
    }))
  );
  function select(id: string) {
    const member = props.results.find((result) => result.id === id);
    if (member) props.select(member);
  }
  return (
    <Combobox
      label={t`Add person`}
      surfaceTitle={<Trans>Add person</Trans>}
      options={options()}
      onValueChange={select}
      query={props.query}
      onQueryChange={props.change}
      filterOption={() => true}
      placeholder={t`Search by username`}
      searchPlaceholder={t`Search by username`}
      loading={props.state === 'searching' && options().length === 0}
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
