import { afterEach, expect, spyOn, test } from 'bun:test';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { blank, mountDetailsScreen } from './mount-profile-details';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

test('location feedback stays with the field and clears after retry and removal', async () => {
  let allowed = false;
  await mountDetailsScreen(blank, true, {
    getCurrentPosition: async () => {
      if (!allowed) throw new Error('denied');
      return { latitude: 1, longitude: 2 };
    },
  });
  const capture = screen.getByTestId('profile-use-geolocation');
  capture.click();
  const feedback = await screen.findByTestId('profile-location-feedback');
  expect(feedback).toHaveAttribute('role', 'alert');
  expect(feedback.textContent).toContain('Check location permissions');
  expect(feedback.closest('form')).toBe(capture.closest('form'));
  allowed = true;
  capture.click();
  await waitFor(() =>
    expect(screen.getByTestId('profile-location-feedback')).toHaveAttribute(
      'role',
      'status'
    )
  );
  expect(screen.getByTestId('profile-location-feedback').textContent).toContain(
    'Save details to keep it'
  );
  screen.getByTestId('profile-stop-geolocation').click();
  flush();
  expect(screen.queryByTestId('profile-location-feedback')).toBeNull();
});

test('location and save requests cannot race each other', async () => {
  const position = Promise.withResolvers<{
    latitude: number;
    longitude: number;
  }>();
  const timeouts = new Map<number, () => void>();
  const { client } = await mountDetailsScreen(
    blank,
    true,
    {
      getCurrentPosition: () => position.promise,
    },
    {
      ...STILL_CLOCK.timers,
      setTimeout: (fn, ms) => timeouts.set(ms, fn),
    }
  );
  const pending = Promise.withResolvers<void>();
  spyOn(client, 'mutate').mockImplementationOnce(async () => {
    await pending.promise;
    return { ok: true, mutationId: '00000000-0000-0000-0000-000000000001' };
  });
  const capture = screen.getByTestId('profile-use-geolocation');
  const save = screen.getByTestId('profile-details-save');
  capture.click();
  flush();
  expect(save).toBeDisabled();
  timeouts.get(15_000)?.();
  flush();
  expect(screen.getByTestId('profile-location-feedback')).toHaveAttribute(
    'role',
    'alert'
  );
  expect(save).toBeDisabled();
  save.click();
  expect(client.mutate).not.toHaveBeenCalled();
  position.resolve({ latitude: 1, longitude: 2 });
  await waitFor(() =>
    expect(screen.getByTestId('profile-location-feedback')).toHaveAttribute(
      'role',
      'status'
    )
  );
  save.click();
  flush();
  expect(capture).toBeDisabled();
  expect(screen.getByTestId('profile-stop-geolocation')).toBeDisabled();
  pending.resolve();
  await waitFor(() => expect(capture).toBeEnabled());
  expect(screen.queryByTestId('profile-location-feedback')).toBeNull();
});

test.each([true, false])(
  'location completion respects a late timezone and clear=%s',
  async (clear) => {
    const position = Promise.withResolvers<{
      latitude: number;
      longitude: number;
    }>();
    const geo = { getCurrentPosition: () => position.promise };
    const initial = {
      ...blank,
      latitude_micros: 4000000,
      longitude_micros: 6000000,
    };
    const { calls, publish } = await mountDetailsScreen(initial, true, geo);
    screen.getByTestId('profile-use-geolocation').click();
    flush();
    publish({ ...initial, timezone: 'Pacific/Auckland' });
    if (clear)
      screen.getByRole('button', { name: 'Stop using my location' }).click();
    position.resolve({ latitude: 1, longitude: 2 });
    await position.promise;
    flush();
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: clear ? 'Use current location' : 'Update location',
        })
      ).toBeTruthy()
    );
    await waitFor(() =>
      expect(screen.getByTestId('profile-details-save')).toBeEnabled()
    );
    screen.getByTestId('profile-details-save').click();
    await waitFor(() =>
      expect(calls[0]?.args).toMatchObject({
        timezone: 'Pacific/Auckland',
        latitudeMicros: clear ? null : 1000000,
        longitudeMicros: clear ? null : 2000000,
      })
    );
  }
);

test.each([false, true])(
  'stopping a stalled update permits immediate save or retry, retry=%s',
  async (retry) => {
    const stale = Promise.withResolvers<{
      latitude: number;
      longitude: number;
    }>();
    const timeouts = new Map<number, () => void>();
    let reads = 0;
    const { calls } = await mountDetailsScreen(
      { ...blank, latitude_micros: 4000000, longitude_micros: 6000000 },
      true,
      {
        getCurrentPosition: async () =>
          ++reads === 1 ? stale.promise : { latitude: 3, longitude: 4 },
      },
      { ...STILL_CLOCK.timers, setTimeout: (fn, ms) => timeouts.set(ms, fn) }
    );
    const save = screen.getByTestId('profile-details-save');
    const capture = screen.getByTestId('profile-use-geolocation');
    capture.click();
    flush();
    timeouts.get(15_000)?.();
    flush();
    screen.getByTestId('profile-stop-geolocation').click();
    flush();
    expect(save).toBeEnabled();
    await waitFor(() =>
      expect(screen.queryByTestId('profile-location-feedback')).toBeNull()
    );
    if (retry) {
      capture.click();
      await waitFor(() => expect(reads).toBe(2));
      await waitFor(() => expect(save).toBeEnabled());
    }
    save.click();
    await waitFor(() => expect(calls).toHaveLength(1));
    stale.resolve({ latitude: 1, longitude: 2 });
    await stale.promise;
    flush();
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: retry ? 3000000 : null,
      longitudeMicros: retry ? 4000000 : null,
    });
    expect(screen.getByTestId('profile-nearby-status').textContent).toContain(
      retry ? 'On.' : 'Off.'
    );
  }
);
