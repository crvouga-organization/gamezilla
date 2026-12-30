import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';

import { isProjectSimName, SIM_PROJECT_SLUG } from './sim-project';
import { SIM_SPEC } from './sim-spec';
import { readDeviceList, selectDevice } from './simctl';

describe('SIM_SPEC', () => {
  test('ids are unique', () => {
    const ids = SIM_SPEC.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('names are unique', () => {
    const names = SIM_SPEC.map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('ios rows pin device type and runtime', () => {
    for (const row of SIM_SPEC) {
      expect(row.platform).toBe('ios');
      expect(row.deviceType).toMatch(
        /^com\.apple\.CoreSimulator\.SimDeviceType\./
      );
      expect(row.runtime).toMatch(/^com\.apple\.CoreSimulator\.SimRuntime\./);
    }
  });

  test('names are project-prefixed', () => {
    for (const row of SIM_SPEC) {
      expect(row.name.startsWith(`${SIM_PROJECT_SLUG}-`)).toBe(true);
      expect(isProjectSimName(row.name)).toBe(true);
    }
  });
});

describe('listProjectDevices', () => {
  test('isProjectSimName filters foreign sims', () => {
    const names = [
      `${SIM_PROJECT_SLUG}-iphone-17-pro-ios-26-0`,
      'foreign-iphone',
    ];
    expect(names.filter((name) => isProjectSimName(name))).toEqual([
      `${SIM_PROJECT_SLUG}-iphone-17-pro-ios-26-0`,
    ]);
  });
});

describe('selectDevice', () => {
  const iphone = present(SIM_SPEC[0], 'the first project simulator spec');
  const phone = {
    udid: '04CD5CB3-7A12-4437-AE51-8844D97F59B0',
    state: 'Shutdown',
    name: iphone.name,
    deviceTypeIdentifier: iphone.deviceType,
  };

  function select(...rows: unknown[]) {
    return selectDevice(
      iphone,
      readDeviceList({ devices: { [iphone.runtime]: rows } })
    );
  }

  test('a device must exist in the requested runtime', () => {
    expect(select()).toBeUndefined();
    const devices = readDeviceList({ devices: { other: [phone] } });
    expect(selectDevice(iphone, devices)).toBeUndefined();
  });

  test('the selected device matches both the name and runtime', () => {
    const devices = readDeviceList({
      devices: {
        other: [{ ...phone, state: 'Booted' }],
        [iphone.runtime]: [phone],
      },
    });
    expect(selectDevice(iphone, devices)).toEqual(phone);
  });

  test('the type and name must both match the project simulator', () => {
    expect(
      select({ ...phone, deviceTypeIdentifier: 'different' })
    ).toBeUndefined();
    expect(select({ ...phone, name: 'foreign' })).toBeUndefined();
  });

  test('an ambiguous selection or invalid identifier cannot be booted', () => {
    expect(
      select(phone, { ...phone, udid: '9551B656-8BEB-4E3D-AEFB-023DD5951402' })
    ).toBeUndefined();
    expect(select({ ...phone, udid: '-'.repeat(36) })).toBeUndefined();
  });

  test('simctl input with a missing device type fails during decoding', () => {
    expect(() =>
      readDeviceList({
        devices: {
          [iphone.runtime]: [{ ...phone, deviceTypeIdentifier: null }],
        },
      })
    ).toThrow();
  });
});
