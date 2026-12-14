import type { PlayStyle } from '@libs/profile-shared-ts/social-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Action,
  type Operation,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  Related,
  Section,
  Task,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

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

function LocationCard(props: {
  readonly fields: LocationFields;
  readonly onChange: (patch: Partial<LocationFields>) => void;
  readonly capture: Operation;
  readonly onClearGeo: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Task>
      <Section purpose="form">
        <Heading purpose="section">
          <Trans>Location</Trans>
        </Heading>
        <Narrative purpose="metadata">
          <Trans>Your coordinates stay private.</Trans>
        </Narrative>
        <AddressFieldsGroup fields={props.fields} onChange={props.onChange} />
        <Section purpose="identity">
          <Action
            purpose="alternative"
            operation={props.capture}
            task="move"
            dataSet={{ testid: 'profile-use-geolocation' }}
          />
          <Show when={props.fields.hasCoords}>
            <Action
              purpose="support"
              label={t`Clear coordinates`}
              run={props.onClearGeo}
            />
          </Show>
        </Section>
      </Section>
    </Task>
  );
}

function GamingCard(props: {
  readonly playStyle: PlayStyle | '';
  readonly onPlayStyle: (v: PlayStyle | '') => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Task>
      <Section purpose="form">
        <Heading purpose="section">
          <Trans>Gaming & recommendations</Trans>
        </Heading>
        <Selection<PlayStyle | ''>
          purpose="answer"
          label={t`Play style`}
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
      </Section>
    </Task>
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
  /** Whether this device can tell where it is; changes what a failed capture says. */
  readonly geolocationSupported: boolean;
  readonly onPatch: (patch: Partial<ProfileDetailsDraft>) => void;
  /** Reads this device's position into the draft; rejects when it cannot. */
  readonly onCaptureLocation: () => Promise<void>;
  /** Saves the draft; rejects when the save failed. */
  readonly onSave: () => Promise<void>;
};

function useCaptureButton(props: ProfileDetailsScreenViewProps): Operation {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.onCaptureLocation(),
    labels: {
      idle: t`Use current location`,
      loading: t`Detecting location…`,
      success: t`Coordinates captured privately for nearby recommendations.`,
      get error() {
        return props.geolocationSupported
          ? t`Could not access your location. Check location permissions.`
          : t`Geolocation is not supported on this device.`;
      },
    },
  });
}

function useSaveButton(props: ProfileDetailsScreenViewProps): Operation {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.onSave(),
    labels: {
      idle: t`Save details`,
      loading: t`Saving…`,
      success: t`Profile details saved`,
      error: t`Couldn't save your details`,
    },
  });
}

/**
 * `/profile/details`, presentational: the Location and Gaming cards of the social profile, with Use current location and Save
 * details (each tells its outcome in a toast).
 * `ProfileDetailsScreen` wires the draft to the person's saved details.
 */
export function ProfileDetailsScreenView(
  props: ProfileDetailsScreenViewProps
): JSX.Element {
  const capture = useCaptureButton(props);
  const save = useSaveButton(props);
  const d = () => props.draft;
  return (
    <Page
      purpose="profile"
      route="profile-details"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans>, href: '/profile/edit' },
        { name: <Trans>Location & play style</Trans> },
      ]}
      decision={
        <Action
          scope="step"
          operation={save}
          dataSet={{ testid: 'profile-details-save' }}
        />
      }
    >
      <Section purpose="directory">
        <LocationCard
          fields={toLocationFields(d())}
          onChange={props.onPatch}
          capture={capture}
          onClearGeo={() => props.onPatch({ latMicros: null, lngMicros: null })}
        />
        <GamingCard
          playStyle={d().playStyle}
          onPlayStyle={(playStyle) => props.onPatch({ playStyle })}
        />
      </Section>
    </Page>
  );
}
