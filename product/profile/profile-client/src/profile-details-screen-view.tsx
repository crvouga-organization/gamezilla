import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  Related,
  Section,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import { PreferenceSelection } from '@platform/ui-semantic-client/semantic-selection';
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
  readonly hasCoords: boolean;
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

function NearbyActions(props: {
  readonly supported: boolean;
  readonly sharing: boolean;
  readonly capture: Operation;
  readonly onStop: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="identity">
      <Show when={props.supported}>
        <Action
          purpose="alternative"
          operation={props.capture}
          task="move"
          dataSet={{ testid: 'profile-use-geolocation' }}
        />
      </Show>
      <Show when={props.sharing}>
        <Action
          purpose="support"
          label={t`Stop using my location`}
          run={props.onStop}
          dataSet={{ testid: 'profile-stop-geolocation' }}
        />
      </Show>
    </Section>
  );
}

function NearbyGroup(props: {
  readonly sharing: boolean;
  readonly supported: boolean;
  readonly capture: Operation;
  readonly onStop: () => void;
}): JSX.Element {
  return (
    <Collection scope="directory" title={<Trans>Players near you</Trans>}>
      <Task>
        <Section purpose="form">
          <Narrative purpose="annotation" testId="profile-nearby-status">
            <Show
              when={props.sharing}
              fallback={
                <Trans>
                  Off. Use this device's location to be matched with players
                  near you.
                </Trans>
              }
            >
              <Trans>
                On. This device's location is used to match you with players
                near you.
              </Trans>
            </Show>{' '}
            <Trans>
              Nobody sees your exact location, only roughly how far away you
              are.
            </Trans>
          </Narrative>
          <Show
            when={props.supported || props.sharing}
            fallback={
              <Narrative
                purpose="annotation"
                testId="profile-nearby-unsupported"
              >
                <Trans>This device cannot share its location.</Trans>
              </Narrative>
            }
          >
            <NearbyActions
              supported={props.supported}
              sharing={props.sharing}
              capture={props.capture}
              onStop={props.onStop}
            />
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

export type ProfileDetailsDraft = {
  readonly city: string;
  readonly region: string;
  readonly country: string;
  readonly timezone: string;
  readonly latMicros: number | null;
  readonly lngMicros: number | null;
  readonly playStyle: PlayStyle | '';
};

function toLocationFields(d: ProfileDetailsDraft): LocationFields {
  return {
    city: d.city,
    region: d.region,
    country: d.country,
    hasCoords: d.latMicros !== null && d.lngMicros !== null,
  };
}

export type ProfileDetailsScreenViewProps = {
  readonly draft: ProfileDetailsDraft;
  /** Whether this device can tell where it is; without it there is no capture to offer. */
  readonly geolocationSupported: boolean;
  /** The privacy choices that decide who sees the typed location, once read. */
  readonly privacy?: LocationPrivacy | undefined;
  /** Opens the privacy settings where that audience is chosen. */
  readonly onOpenPrivacy?: (() => void) | undefined;
  readonly loading?: boolean;
  readonly onPatch: (patch: Partial<ProfileDetailsDraft>) => void;
  /** Reads this device's position into the draft; rejects when it cannot. */
  readonly onCaptureLocation: () =>
    | Promise<void>
    | Promise<'handled' | undefined>;
  /** Saves the draft; rejects when the save failed. */
  readonly onSave: () => Promise<void>;
};

function useCaptureButton(props: ProfileDetailsScreenViewProps): Operation {
  const { t } = useLingui();
  const sharing = () =>
    props.draft.latMicros !== null && props.draft.lngMicros !== null;
  return useOperation({
    operation: () => props.onCaptureLocation(),
    labels: {
      get idle() {
        return sharing() ? t`Update location` : t`Use current location`;
      },
      get loading() {
        return t`Detecting location…`;
      },
      get success() {
        return t`Location added. Save details to keep it.`;
      },
      get error() {
        return t`Could not access your location. Check location permissions.`;
      },
    },
  });
}

function useSaveButton(props: ProfileDetailsScreenViewProps): Operation {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.onSave(),
    get disabled() {
      return props.loading === true;
    },
    labels: {
      get idle() {
        return t`Save details`;
      },
      get loading() {
        return t`Saving…`;
      },
      get success() {
        return t`Profile details saved`;
      },
      get error() {
        return t`Couldn't save your details`;
      },
    },
  });
}

/**
 * `/profile/details`, presentational: where the person is (with who sees it
 * on their profile and the way to change that), whether this device's
 * location is used to match nearby players (with a plain off), and play
 * style; Save details tells its outcome in a toast.
 * `ProfileDetailsScreen` wires the draft to the person's saved details.
 */
export function ProfileDetailsScreenView(
  props: ProfileDetailsScreenViewProps
): JSX.Element {
  const capture = useCaptureButton(props);
  const save = useSaveButton(props);
  const d = () => props.draft;
  const fields = () => toLocationFields(d());
  return (
    <Page
      purpose="editor"
      route="profile-details"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans>, href: '/profile/edit' },
        { name: <Trans>Location & play style</Trans> },
      ]}
      decision={
        <Action
          purpose="primary"
          scope="step"
          operation={save}
          dataSet={{ testid: 'profile-details-save' }}
        />
      }
    >
      <LocationGroup
        fields={fields()}
        onChange={props.onPatch}
        privacy={props.privacy}
        onOpenPrivacy={props.onOpenPrivacy}
      />
      <NearbyGroup
        sharing={fields().hasCoords}
        supported={props.geolocationSupported}
        capture={capture}
        onStop={() => props.onPatch({ latMicros: null, lngMicros: null })}
      />
      <PlayStyleGroup
        playStyle={d().playStyle}
        onPlayStyle={(playStyle) => props.onPatch({ playStyle })}
      />
    </Page>
  );
}
