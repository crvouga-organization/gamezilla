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
import { createSignal, Show } from 'solid-js';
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
  readonly saving: boolean;
  readonly capturing: boolean;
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
      <Show when={props.sharing || props.capturing}>
        <Action
          purpose="support"
          label={
            props.sharing
              ? t`Stop using my location`
              : t`Cancel location request`
          }
          disabled={props.saving}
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
  readonly capture: ReturnType<typeof useCaptureButton>;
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
              saving={props.capture.saving()}
              capturing={props.capture.capturing()}
              capture={props.capture.operation}
              onStop={props.capture.stop}
            />
            <LocationFeedback capture={props.capture} />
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
  readonly onCancel: () => void;
};

function LocationFeedback(props: {
  readonly capture: ReturnType<typeof useCaptureButton>;
}): JSX.Element {
  return (
    <>
      <Show when={props.capture.operation.failureMessage()}>
        {(message) => (
          <FormFeedback>
            <Alert
              severity="error"
              dataSet={{ testid: 'profile-location-feedback' }}
            >
              {message()}
            </Alert>
          </FormFeedback>
        )}
      </Show>
      <Show when={props.capture.added()}>
        <FormFeedback>
          <Alert
            severity="success"
            dataSet={{ testid: 'profile-location-feedback' }}
          >
            <Trans>Location added. Save details to keep it.</Trans>
          </Alert>
        </FormFeedback>
      </Show>
    </>
  );
}

function useLocationRequest(props: ProfileDetailsScreenViewProps) {
  const [request, setRequest] = createSignal<
    PromiseWithResolvers<'handled'> | undefined
  >(undefined);
  return {
    pending: () => request() !== undefined,
    cancel() {
      request()?.resolve('handled');
      setRequest(undefined);
    },
    async start() {
      const pending = Promise.withResolvers<'handled'>();
      setRequest(pending);
      try {
        return (
          (await Promise.race([props.onCaptureLocation(), pending.promise])) ??
          undefined
        );
      } finally {
        setRequest(undefined);
      }
    },
  };
}

function useCaptureButton(props: ProfileDetailsScreenViewProps) {
  const { t } = useLingui();
  const [added, setAdded] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const location = useLocationRequest(props);
  const sharing = () =>
    props.draft.latMicros !== null && props.draft.lngMicros !== null;
  const operation = useOperation({
    inlineError: true,
    get disabled() {
      return saving();
    },
    operation: () => {
      setAdded(false);
      return location.start();
    },
    onSuccess: () => setAdded(true),
    labels: {
      get idle() {
        return sharing() ? t`Update location` : t`Use current location`;
      },
      get loading() {
        return t`Detecting location…`;
      },
      get error() {
        return location.pending()
          ? t`Still waiting for your location.`
          : t`Could not access your location. Check location permissions.`;
      },
    },
  });
  return {
    operation,
    added,
    saving,
    capturing: location.pending,
    stop() {
      props.onPatch({ latMicros: null, lngMicros: null });
      location.cancel();
      operation.reset();
      setAdded(false);
    },
    async save() {
      setSaving(true);
      try {
        await props.onSave();
        setAdded(false);
      } finally {
        setSaving(false);
      }
    },
  };
}

/**
 * `/profile/details`, presentational: where the person is (with who sees it
 * on their profile and the way to change that), whether this device's
 * location is used to match nearby players (with a plain off), and play
 * style. A failed save keeps the draft and its error beside the actions.
 * `ProfileDetailsScreen` wires the draft to the person's saved details.
 */
export function ProfileDetailsScreenView(
  props: ProfileDetailsScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const capture = useCaptureButton(props);
  const fields = () => toLocationFields(props.draft);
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
        run: capture.save,
        get allowed() {
          return !props.loading && !capture.capturing();
        },
        dataSet: { testid: 'profile-details-save' },
      }}
    >
      <LocationGroup
        fields={fields()}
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
        <NearbyGroup
          sharing={fields().hasCoords}
          supported={props.geolocationSupported}
          capture={capture}
        />
        <PlayStyleGroup
          playStyle={props.draft.playStyle}
          onPlayStyle={(playStyle) => props.onPatch({ playStyle })}
        />
      </Show>
    </Edit>
  );
}
