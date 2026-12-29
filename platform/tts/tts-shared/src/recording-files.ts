export const RECORDINGS_INDEX = 'index.json';

export const RELEASE_RECORDINGS_DIRECTORY = 'voice';

const RECORDING_FILE = /^[0-9a-f]{32}\.mp3$/;

export function isRecordingFile(name: unknown): name is string {
  return typeof name === 'string' && RECORDING_FILE.test(name);
}
