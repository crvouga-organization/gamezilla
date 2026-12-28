import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { GeolocationPort } from '@product/app-env-client/client-env';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { coordsToMicros } from '@product/profile-shared/social-types';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup, Show } from 'solid-js';
import {
  type ProfileDetailsDraft,
  ProfileDetailsScreenView,
} from './profile-details-screen-view';
import { useLeaveProfileEditor } from './use-leave-profile-editor';
import {
  useOwnPrivacySettings,
  useOwnProfileDetails,
} from './use-social-profile';

const EMPTY_DRAFT: ProfileDetailsDraft = {
  city: '',
  region: '',
  country: '',
  timezone: '',
  latMicros: null,
  lngMicros: null,
  playStyle: '',
};

function nonNullStr(v: string | null): string {
  return v ?? '';
}

function draftFromDetails(
  d: ReturnType<typeof useOwnProfileDetails>['details'] extends () => infer T
    ? T
    : never
): ProfileDetailsDraft {
  const defaultTz = dateTimeFormat(undefined).resolvedOptions().timeZone ?? '';
  return {
    city: nonNullStr(d.city),
    region: nonNullStr(d.region),
    country: nonNullStr(d.country),
    timezone: d.timezone ?? defaultTz,
    latMicros: d.latitudeMicros,
    lngMicros: d.longitudeMicros,
    playStyle: d.playStyle ?? '',
  };
}

function draftToInput(d: ProfileDetailsDraft) {
  return {
    city: d.city || null,
    region: d.region || null,
    country: d.country || null,
    timezone: d.timezone || null,
    latitudeMicros: d.latMicros,
    longitudeMicros: d.lngMicros,
    playStyle: d.playStyle === '' ? null : d.playStyle,
  };
}

function useProfileDetailsDraft(
  getGeolocation: () => GeolocationPort | undefined
) {
  const { details, saveDetails, isLoading } = useOwnProfileDetails();
  const [edits, setEdits] = createSignal<Partial<ProfileDetailsDraft>>({});
  const draft = createMemo(() => {
    const d = details();
    const hasAny =
      d.city !== null ||
      d.region !== null ||
      d.country !== null ||
      d.timezone !== null ||
      d.latitudeMicros !== null ||
      d.longitudeMicros !== null ||
      d.playStyle !== null;
    const local = edits();
    return {
      ...(hasAny || local.latMicros != null
        ? draftFromDetails(d)
        : EMPTY_DRAFT),
      ...local,
    };
  });
  let captureId = 0;
  onCleanup(() => {
    captureId++;
  });
  const patch = (p: Partial<ProfileDetailsDraft>) => {
    if ('latMicros' in p || 'lngMicros' in p) captureId++;
    setEdits((prev) => ({ ...prev, ...p }));
  };
  const capture = async (): Promise<'handled' | undefined> => {
    const geolocation = getGeolocation();
    if (!geolocation) throw new Error('no geolocation');
    const id = ++captureId;
    try {
      const coords = await geolocation.getCurrentPosition();
      if (id !== captureId) return 'handled';
      patch({
        latMicros: coordsToMicros(coords.latitude),
        lngMicros: coordsToMicros(coords.longitude),
      });
      return undefined;
    } catch (error) {
      if (id !== captureId) return 'handled';
      throw error;
    }
  };
  const save = () => {
    if (isLoading()) throw new Error('Profile details have not loaded');
    return saveDetails(draftToInput(draft()));
  };
  return { draft, patch, capture, save, isLoading };
}

/** `/profile/details`: wires `ProfileDetailsScreenView` to the saved details and geolocation. */
export function ProfileDetailsScreen(): JSX.Element {
  const owner = useMyId();
  const env = useOptionalClientEnv();
  return (
    <Show when={owner()} keyed>
      {(_accountId) => <ProfileDetailsEditor geolocation={env?.geolocation} />}
    </Show>
  );
}

export function ProfileDetailsEditor(props: {
  readonly geolocation: GeolocationPort | undefined;
}): JSX.Element {
  const state = useProfileDetailsDraft(() => props.geolocation);
  const router = useRouter();
  const leave = useLeaveProfileEditor();
  const privacy = useOwnPrivacySettings();
  return (
    <ProfileDetailsScreenView
      draft={state.draft()}
      geolocationSupported={props.geolocation !== undefined}
      loading={state.isLoading() || privacy.isLoading()}
      privacy={privacy.isLoading() ? undefined : privacy.settings()}
      onOpenPrivacy={() => router.push('/profile/social-privacy')}
      onPatch={state.patch}
      onCaptureLocation={state.capture}
      onSave={state.save}
      onCancel={leave}
    />
  );
}
