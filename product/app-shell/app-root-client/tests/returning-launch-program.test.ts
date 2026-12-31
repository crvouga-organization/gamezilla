import { afterEach, expect, test } from 'bun:test';
import {
  clearLocalDatabaseReady,
  markLocalDatabaseReady,
} from '@product/app-root-client/local-db-boot-marker';
import { returningLaunchProgram } from '@product/app-root-client/wall-startup';

const PROGRAM = '__SQLITE_TRANSACTION_PROGRAM__';

afterEach(() => {
  clearLocalDatabaseReady();
  Reflect.deleteProperty(globalThis, PROGRAM);
});

test('only a device with a saved database fetches the database program before the app code', () => {
  Reflect.set(globalThis, PROGRAM, 'program-a.js');
  clearLocalDatabaseReady();
  expect(returningLaunchProgram()).toBeUndefined();
  markLocalDatabaseReady('user_a');
  expect(returningLaunchProgram()).toBe('program-a.js');
});

test('a build without a database program asks for none', () => {
  markLocalDatabaseReady('user_a');
  expect(returningLaunchProgram()).toBeUndefined();
});
