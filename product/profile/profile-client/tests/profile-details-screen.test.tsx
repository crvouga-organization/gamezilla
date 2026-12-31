import { afterEach, expect, spyOn, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { blank, mountDetailsScreen, OWNER_ID } from './mount-profile-details';

afterEach(cleanup);

test('rehydrates coordinates-only profile details and preserves them on save', async () => {
  const { calls } = await mountDetailsScreen({
    id: OWNER_ID,
    owner_id: OWNER_ID,
    city: null,
    region: null,
    country: null,
    timezone: 'America/Los_Angeles',
    latitude_micros: 45_517_000,
    longitude_micros: -122_650_000,
    play_style: null,
    created_at: null,
    updated_at: null,
    deleted_at: null,
  });

  await waitFor(() => {
    expect(
      screen.getByRole('button', { name: 'Stop using my location' })
    ).toBeDefined();
  });

  screen.getByTestId('profile-details-save').click();

  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toEqual({
    name: 'updateProfileDetails',
    args: {
      city: null,
      region: null,
      country: null,
      timezone: 'America/Los_Angeles',
      latitudeMicros: 45_517_000,
      longitudeMicros: -122_650_000,
      playStyle: null,
    },
  });
});

test('rehydrates region-only profile details and preserves region on save', async () => {
  const { calls } = await mountDetailsScreen({
    id: OWNER_ID,
    owner_id: OWNER_ID,
    city: null,
    region: 'Oregon',
    country: null,
    timezone: null,
    latitude_micros: null,
    longitude_micros: null,
    play_style: null,
    created_at: null,
    updated_at: null,
    deleted_at: null,
  });

  await waitFor(() => {
    const region = screen.getByTestId('profile-region-input');
    const input =
      region instanceof HTMLInputElement
        ? region
        : region.querySelector('input');
    expect(input?.value).toBe('Oregon');
  });

  screen.getByTestId('profile-details-save').click();

  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]?.args).toMatchObject({
    city: null,
    region: 'Oregon',
    country: null,
    latitudeMicros: null,
    longitudeMicros: null,
    playStyle: null,
  });
});

test('Cancel leaves a directly opened details editor without saving the draft', async () => {
  const { calls, replace } = await mountDetailsScreen(blank);
  fireEvent.input(screen.getByRole('textbox', { name: 'City' }), {
    target: { value: 'Portland' },
  });
  flush();
  screen.getByRole('button', { name: 'Cancel' }).click();
  expect(calls).toHaveLength(0);
  expect(replace).toHaveBeenCalledWith('/profile/edit');
});

test('keyboard submission reports a failed save inline and retries with the same draft', async () => {
  const { calls, client } = await mountDetailsScreen(blank);
  const city = screen.getByRole('textbox', { name: 'City' });
  const form = city.closest('form');
  if (!form) throw new Error('Profile details must be a form');
  const save = screen.getByRole('button', { name: 'Save details' });
  expect(save.getAttribute('type')).toBe('submit');
  fireEvent.input(city, { target: { value: 'Portland' } });
  flush();
  spyOn(client, 'mutate').mockRejectedValueOnce(new Error('offline'));
  fireEvent.submit(form);
  const error = await screen.findByRole('alert');
  expect(form.contains(error)).toBe(true);
  expect(error.textContent).toContain("Couldn't save your details");
  expect(screen.getByDisplayValue('Portland')).toBe(city);
  save.click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({ city: 'Portland' })
  );
  expect(screen.queryByRole('alert')).toBeNull();
});

// regression: a-refused-place-name-gave-no-reason
test('a place name that is refused says so', async () => {
  const { client } = await mountDetailsScreen(blank);
  spyOn(client, 'mutate').mockResolvedValueOnce({
    ok: false,
    failures: [
      {
        rule: 'updateProfileDetails',
        code: 'PLACE_NAME_NOT_ALLOWED',
        message: 'That place name is not allowed.',
      },
    ],
  });
  screen.getByTestId('profile-details-save').click();
  const error = await screen.findByRole('alert');
  expect(error.textContent).toContain("That place name can't be used");
  expect(error.closest('[data-unexplained]')).toBeNull();
});

test('a late profile snapshot fills untouched fields and keeps local edits', async () => {
  const { calls, publish } = await mountDetailsScreen(blank);
  const field = screen.getByTestId('profile-city-input');
  const city =
    field instanceof HTMLInputElement ? field : field.querySelector('input');
  if (!city) throw new Error('city input missing');
  fireEvent.input(city, { target: { value: 'Portland' } });
  flush();
  publish({ ...blank, city: 'Eugene', region: 'Oregon' });
  await waitFor(() => expect(city.value).toBe('Portland'));
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({ city: 'Portland', region: 'Oregon' })
  );
});

test('changing language updates both profile actions without remounting', async () => {
  const { i18n } = await mountDetailsScreen(blank, true, {
    getCurrentPosition: () => Promise.reject(new Error('unused')),
  });
  expect(screen.getByRole('button', { name: 'Save details' })).toBeTruthy();
  i18n.loadAndActivate({
    locale: 'fr',
    messages: { XoFjKH: ['Enregistrer'], lIngw8: ['Localiser'] },
  });
  flush();
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Localiser' })).toBeTruthy();
});

test('a partial draft cannot erase unseen values while the profile is loading', async () => {
  const { calls, publish } = await mountDetailsScreen(blank, false);
  expect(screen.queryByTestId('profile-location-audience')).toBeNull();
  expect(screen.queryByTestId('profile-nearby-status')).toBeNull();
  screen.getByTestId('profile-details-save').click();
  flush();
  expect(calls).toHaveLength(0);
  publish({ ...blank, latitude_micros: 1200000, longitude_micros: 3400000 });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Stop using my location' })
    ).toBeTruthy()
  );
  expect(screen.getByTestId('profile-location-audience')).toBeTruthy();
  expect(screen.getByTestId('profile-nearby-status').textContent).toContain(
    'On.'
  );
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: 1200000,
      longitudeMicros: 3400000,
    })
  );
});

// regression: profile-details-buttons-drop-when-read
test('the buttons under the form wait until the saved details are in it', async () => {
  const { publish } = await mountDetailsScreen(blank, false);
  const waiting = () =>
    screen.getByTestId('profile-details-save').closest('form')?.dataset[
      'grows'
    ] === 'true';
  expect(waiting()).toBe(true);
  publish({ ...blank, city: 'Eugene' });
  await waitFor(() =>
    expect(screen.getByTestId('profile-nearby-status')).toBeTruthy()
  );
  expect(waiting()).toBe(false);
});

test('an account change retires the previous draft before the next save', async () => {
  const { store, publish, calls } = await mountDetailsScreen(blank);
  const field = screen.getByTestId('profile-city-input');
  const city =
    field instanceof HTMLInputElement ? field : field.querySelector('input');
  if (!city) throw new Error('missing city');
  fireEvent.input(city, { target: { value: 'Portland' } });
  flush();
  const other = '88ec5255-3ed5-4d8c-9ad9-bd183cb34448';
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, other);
  flush();
  publish({ ...blank, owner_id: other, city: 'Seattle' });
  await waitFor(() => expect(screen.getByDisplayValue('Seattle')).toBeTruthy());
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({ city: 'Seattle' })
  );
});

test('saved coordinates can be removed on a device without location access', async () => {
  const { calls } = await mountDetailsScreen({
    ...blank,
    latitude_micros: 4000000,
    longitude_micros: 6000000,
  });
  const stop = await screen.findByRole('button', {
    name: 'Stop using my location',
  });
  expect(screen.queryByTestId('profile-use-geolocation')).toBeNull();
  fireEvent.click(stop);
  flush();
  expect(screen.getByTestId('profile-nearby-unsupported')).toBeTruthy();
  fireEvent.click(screen.getByTestId('profile-details-save'));
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: null,
      longitudeMicros: null,
    })
  );
});
