import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Edit,
  Field,
  FormFeedback,
} from '@platform/ui-semantic-client/semantic-field';
import {
  Related,
  Section,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import { PreferenceSelection } from '@platform/ui-semantic-client/semantic-selection';
import { Alert, Loading } from '@platform/ui-semantic-client/semantic-state';
import type { PlayStyle } from '@product/profile-shared/social-types';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type LocationAudience,
  type LocationPrivacy,
  locationAudience,
} from './location-audience';

type LocationFields = {
  readonly city: string;
  readonly region: string;
  readonly country: string;
};

function AddressFieldsGroup(props: {
  readonly fields: LocationFields;
  readonly onChange: (patch: Partial<LocationFields>) => void;
}): JSX.Element {
  const { t } = useLingui();
  const f = () => props.fields;
  return (
    <>
      <Related relationship="address">
        <Field
          meaning="text"
          label={t`City`}
          value={f().city}
          placeholder={t`San Francisco`}
          onEdit={(city) => props.onChange({ city })}
          dataSet={{ testid: 'profile-city-input' }}
        />
        <Field
          meaning="text"
          label={t`State / Region`}
          value={f().region}
          placeholder={t`California`}
          onEdit={(region) => props.onChange({ region })}
          dataSet={{ testid: 'profile-region-input' }}
        />
      </Related>
      <Field
        meaning="text"
        label={t`Country`}
        value={f().country}
        placeholder={t`United States`}
        onEdit={(country) => props.onChange({ country })}
        dataSet={{ testid: 'profile-country-input' }}
      />
    </>
  );
}

function useAudienceText(audience: () => LocationAudience): () => string {
  const { t } = useLingui();
  return () => {
    const who = audience();
    if (who.shown === 'nothing')
      return t`Only you see this. Your profile does not show a location.`;
    const friends = who.to === 'friends';
    if (who.shown === 'city')
      return friends
        ? t`Your friends see your city, region and country on your profile.`
        : t`Everyone sees your city, region and country on your profile.`;
    if (who.shown === 'region')
      return friends
        ? t`Your friends see your region and country on your profile.`
        : t`Everyone sees your region and country on your profile.`;
    return friends
      ? t`Your friends see only your country on your profile.`
      : t`Everyone sees only your country on your profile.`;
  };
}

function LocationAudienceLine(props: {
  readonly privacy: LocationPrivacy;
  readonly onOpenPrivacy: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const text = useAudienceText(() => locationAudience(props.privacy));
  return (
    <Section purpose="identity">
      <Narrative purpose="annotation" testId="profile-location-audience">
        {text()}
      </Narrative>
      <Show when={props.onOpenPrivacy}>
        {(open) => (
          <Action
            purpose="support"
            label={t`Change who sees it`}
            run={open()}
            dataSet={{ testid: 'profile-location-privacy' }}
          />
        )}
      </Show>
    </Section>
  );
}

function LocationGroup(props: {
  readonly fields: LocationFields;
  readonly onChange: (patch: Partial<LocationFields>) => void;
  readonly privacy: LocationPrivacy | undefined;
  readonly onOpenPrivacy: (() => void) | undefined;
}): JSX.Element {
  return (
    <Collection scope="directory" title={<Trans>Where you are</Trans>}>
      <Task>
        <Section purpose="form">
          <AddressFieldsGroup fields={props.fields} onChange={props.onChange} />
          <Show when={props.privacy}>
            {(privacy) => (
              <LocationAudienceLine
                privacy={privacy()}
                onOpenPrivacy={props.onOpenPrivacy}
              />
            )}
          </Show>
        </Section>
      </Task>
    </Collection>
  );
}

function SavedDeviceLocation(props: {
  readonly removing: boolean;
  readonly saving: boolean;
  readonly onChange: (choice: 'saved' | 'remove') => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="directory" title={<Trans>Saved device location</Trans>}>
      <Task>
        <Section purpose="form">
          <Narrative purpose="annotation">
            <Trans>
              Removing your saved device location keeps the city, region and
              country you entered.
            </Trans>
          </Narrative>
          <Action
            purpose="support"
            label={
              props.removing ? t`Undo removal` : t`Remove saved device location`
            }
            disabled={props.saving}
            run={() => props.onChange(props.removing ? 'saved' : 'remove')}
            dataSet={{ testid: 'profile-stop-geolocation' }}
          />
          <Show when={props.removing}>
            <FormFeedback>
              <Alert
                severity="info"
                dataSet={{ testid: 'profile-location-feedback' }}
              >
                <Trans>
                  Save details to remove your saved device location.
                </Trans>
              </Alert>
            </FormFeedback>
          </Show>
        </Section>
      </Task>
    </Collection>
  );
}

function PlayStyleGroup(props: {
  readonly playStyle: PlayStyle | '';
  readonly onPlayStyle: (v: PlayStyle | '') => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>How you play</Trans>}
      help={
        <Details
          purpose="help"
          title={t`Play style`}
          toggleTestId="profile-play-style-help"
        >
          <Narrative purpose="body">
            <Trans>Shown on your profile as a badge.</Trans>
          </Narrative>
        </Details>
      }
    >
      <PreferenceSelection<PlayStyle | ''>
        title={t`Play style`}
        value={props.playStyle}
        change={props.onPlayStyle}
        options={[
          { value: '', label: t`Not specified` },
          { value: 'casual', label: t`Casual` },
          { value: 'competitive', label: t`Competitive` },
          { value: 'social', label: t`Social` },
          { value: 'learner', label: t`Learner` },
        ]}
      />
    </Collection>
  );
}

export type ProfileDetailsDraft = LocationFields & {
  readonly playStyle: PlayStyle | '';
  readonly deviceLocation: 'saved' | 'remove' | null;
};

export type ProfileDetailsScreenViewProps = {
  readonly draft: ProfileDetailsDraft;
  /** The privacy choices that decide who sees the typed location, once read. */
  readonly privacy?: LocationPrivacy | undefined;
  /** Opens the privacy settings where that audience is chosen. */
  readonly onOpenPrivacy?: (() => void) | undefined;
  readonly loading?: boolean;
  readonly saving?: boolean;
  readonly onPatch: (patch: Partial<ProfileDetailsDraft>) => void;
  /** Saves the draft; rejects when the save failed. */
  readonly onSave: () => Promise<void>;
  readonly onCancel: () => void;
};

/** Edit the place shown on the profile, remove an old device location, and choose a play style. */
export function ProfileDetailsScreenView(
  props: ProfileDetailsScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Edit
      subject="profile-details"
      route="profile-details"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans>, href: '/profile/edit' },
        { name: <Trans>Location & play style</Trans> },
      ]}
      reading={props.loading}
      cancel={{ label: <Trans>Cancel</Trans>, run: props.onCancel }}
      save={{
        label: <Trans>Save details</Trans>,
        pending: <Trans>Saving…</Trans>,
        success: t`Profile details saved`,
        failure: t`Couldn't save your details`,
        run: props.onSave,
        get allowed() {
          return !props.loading;
        },
        dataSet: { testid: 'profile-details-save' },
      }}
    >
      <LocationGroup
        fields={props.draft}
        onChange={props.onPatch}
        privacy={props.privacy}
        onOpenPrivacy={props.onOpenPrivacy}
      />
      <Show
        when={!props.loading}
        fallback={
          <Loading
            scope="section"
            awaiting="list"
            caption={<Trans>Loading your profile details…</Trans>}
          />
        }
      >
        <Show when={props.draft.deviceLocation !== null}>
          <SavedDeviceLocation
            removing={props.draft.deviceLocation === 'remove'}
            saving={props.saving === true}
            onChange={(deviceLocation) => props.onPatch({ deviceLocation })}
          />
        </Show>
        <PlayStyleGroup
          playStyle={props.draft.playStyle}
          onPlayStyle={(playStyle) => props.onPatch({ playStyle })}
        />
      </Show>
    </Edit>
  );
}
