import { expect, test } from 'bun:test';
import { TEST_DEVICE_PORTS_GLOBAL } from '@product/app-root-client/test-device-ports';
import { webviewDevice } from '@product/test-world-harness/device-probes';

const HOOK = `globalThis.${TEST_DEVICE_PORTS_GLOBAL}`;

function closedScript(call: string): string {
  return `(async () => JSON.stringify(await ${HOOK}.${call}))()`;
}

function recorded(answer: unknown) {
  const scripts: string[] = [];
  const device = webviewDevice({
    evaluate: (script) => {
      scripts.push(script);
      return Promise.resolve(answer);
    },
  });
  return { device, scripts };
}

test('webview probes evaluate closed hook calls', async () => {
  const hostile = '");alert(1);//';
  const { device, scripts } = recorded('[]');
  await device.clipboardWrites();
  await device.hapticCalls();
  await device.playedAudioSources();
  expect(scripts).toEqual([
    closedScript('clipboardWrites()'),
    closedScript('hapticCalls()'),
    closedScript('playedAudioSources()'),
  ]);
  for (const script of scripts) {
    expect(script).not.toContain('JSON.stringify("');
    expect(script).not.toContain(hostile);
    expect(script.includes(HOOK)).toBe(true);
  }
});

test('reduced motion is the literals true and false', async () => {
  const { device, scripts } = recorded(undefined);
  await device.setReducedMotion(true);
  await device.setReducedMotion(false);
  expect(scripts).toEqual([
    closedScript('setReducedMotion(true)'),
    closedScript('setReducedMotion(false)'),
  ]);
});

test('a webview probe checks the hook payload', async () => {
  const status = {
    playing: false,
    isLoaded: true,
    duration: 1,
    currentTime: 0,
    didJustFinish: false,
  };
  const sounds = recorded('true');
  expect(await sounds.device.soundsOn()).toBe(true);
  expect(sounds.scripts).toEqual([closedScript('soundsOn()')]);

  const failures = recorded('2');
  expect(await failures.device.audioFailures()).toBe(2);
  expect(failures.scripts).toEqual([closedScript('audioFailures()')]);

  const state = recorded(JSON.stringify([{ source: 'move', status }]));
  expect(await state.device.audioState()).toEqual([{ source: 'move', status }]);

  const cleared = recorded(undefined);
  await cleared.device.failAudio();
  expect(cleared.scripts).toEqual([closedScript('failAudio()')]);

  const malformed = recorded('[1]');
  await expect(malformed.device.clipboardWrites()).rejects.toThrow(
    'The device answered clipboardWrites with an unexpected value'
  );
  const missing = recorded(undefined);
  await expect(missing.device.soundsOn()).rejects.toThrow(
    'The device answered soundsOn with an unexpected value'
  );
});
