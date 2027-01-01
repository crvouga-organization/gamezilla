import { afterEach, expect, spyOn, test } from 'bun:test';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { blank, mountDetailsScreen } from './mount-profile-details';

afterEach(cleanup);

const saved = {
  ...blank,
  city: 'Portland',
  region: 'Oregon',
  country: 'United States',
  timezone: 'America/Los_Angeles',
  play_style: 'social',
  latitude_micros: 45_517_000,
  longitude_micros: -122_650_000,
};

function expectNoLocationRequest() {
  expect(screen.queryAllByText(/players near you/i)).toHaveLength(0);
  expect(screen.queryByText(/how far away/i)).toBeNull();
  expect(screen.queryByTestId('profile-use-geolocation')).toBeNull();
  expect(
    screen.queryByRole('button', {
      name: /use current location|update location/i,
    })
  ).toBeNull();
}

test('a player who never shared a location can save a city without a device location', async () => {
  const { calls } = await mountDetailsScreen(blank);
  expectNoLocationRequest();
  expect(screen.queryByTestId('profile-stop-geolocation')).toBeNull();
  fireEvent.input(screen.getByRole('textbox', { name: 'City' }), {
    target: { value: 'Portland' },
  });
  flush();
  screen.getByRole('button', { name: 'Save details' }).click();
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toEqual({
    name: 'updateProfileDetails',
    args: {
      city: 'Portland',
      region: null,
      country: null,
      timezone: null,
      playStyle: null,
    },
  });
});

test('editing a place never sends previously saved coordinates back', async () => {
  const { calls } = await mountDetailsScreen(saved);
  expectNoLocationRequest();
  expect(
    screen.getByRole('button', { name: 'Remove saved device location' })
  ).toBeEnabled();
  fireEvent.input(screen.getByRole('textbox', { name: 'City' }), {
    target: { value: 'Eugene' },
  });
  flush();
  screen.getByRole('button', { name: 'Save details' }).click();
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]?.args).toEqual({
    city: 'Eugene',
    region: 'Oregon',
    country: 'United States',
    timezone: 'America/Los_Angeles',
    playStyle: 'social',
  });
});

function removeLocation() {
  screen.getByRole('button', { name: 'Remove saved device location' }).click();
  flush();
}

test('removing a saved location needs no device access and keeps other details, including late changes', async () => {
  const { calls, publish } = await mountDetailsScreen(saved);
  removeLocation();
  expect(calls).toHaveLength(0);
  expect(screen.getByTestId('profile-location-feedback')).toHaveTextContent(
    'Save details to remove your saved device location.'
  );
  publish({ ...saved, timezone: 'Pacific/Auckland' });
  screen.getByRole('button', { name: 'Save details' }).click();
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toEqual({
    name: 'updateProfileDetails',
    args: {
      city: 'Portland',
      region: 'Oregon',
      country: 'United States',
      timezone: 'Pacific/Auckland',
      playStyle: 'social',
      latitudeMicros: null,
      longitudeMicros: null,
    },
  });
  publish({ ...saved, latitude_micros: null, longitude_micros: null });
  expect(screen.queryByTestId('profile-stop-geolocation')).toBeNull();
  expect(screen.queryByTestId('profile-location-feedback')).toBeNull();
  expectNoLocationRequest();
});

test.each(['latitude_micros', 'longitude_micros'])(
  'a lone %s of zero can still be removed without adding a timezone',
  async (field) => {
    const { calls } = await mountDetailsScreen({ ...blank, [field]: 0 });
    removeLocation();
    screen.getByRole('button', { name: 'Save details' }).click();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: null,
      longitudeMicros: null,
      timezone: null,
    });
  }
);

test('undo keeps the saved location without transmitting it or losing a city edit', async () => {
  const { calls } = await mountDetailsScreen(saved);
  fireEvent.input(screen.getByRole('textbox', { name: 'City' }), {
    target: { value: 'Eugene' },
  });
  flush();
  removeLocation();
  screen.getByRole('button', { name: 'Undo removal' }).click();
  flush();
  expect(screen.queryByTestId('profile-location-feedback')).toBeNull();
  screen.getByRole('button', { name: 'Save details' }).click();
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]?.args).toMatchObject({ city: 'Eugene' });
  expect(calls[0]?.args).not.toHaveProperty('latitudeMicros');
  expect(calls[0]?.args).not.toHaveProperty('longitudeMicros');
});

test('a failed save keeps removal ready to retry and cannot change it mid-save', async () => {
  const { client, calls } = await mountDetailsScreen(saved);
  const pending = Promise.withResolvers<never>();
  spyOn(client, 'mutate').mockImplementationOnce(() => pending.promise);
  const city = screen.getByRole('textbox', { name: 'City' });
  fireEvent.input(city, { target: { value: 'Eugene' } });
  removeLocation();
  const save = screen.getByRole('button', { name: 'Save details' });
  save.click();
  flush();
  expect(screen.getByRole('button', { name: 'Undo removal' })).toBeDisabled();
  expect(screen.queryByText(/Save details to remove/)).toBeNull();
  expect(screen.getByDisplayValue('Eugene')).toBe(city);
  fireEvent.input(city, { target: { value: 'Salem' } });
  pending.reject(new Error('offline'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/reconnect/i);
  expect(screen.getByTestId('profile-location-feedback')).toHaveTextContent(
    /device location is still saved/i
  );
  expect(screen.queryByText(/Save details to remove/)).toBeNull();
  expect(screen.getByDisplayValue('Salem')).toBe(city);
  expect(screen.getByRole('button', { name: 'Undo removal' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Retry save' })).toBe(save);
  save.click();
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]?.args).toMatchObject({
    city: 'Salem',
    playStyle: 'social',
    latitudeMicros: null,
    longitudeMicros: null,
  });
});
