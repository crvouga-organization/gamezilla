import {
  RECORDINGS_INDEX,
  RELEASE_RECORDINGS_DIRECTORY,
} from '@platform/tts-shared/recording-files';
import {
  installReleaseFiles,
  type ReleaseFile,
  textFile,
} from './release-files';

export function installReleaseVoice(
  recordings: readonly ReleaseFile[],
  dist: string
) {
  const names = recordings.map((recording) => recording.name);
  return installReleaseFiles(dist, RELEASE_RECORDINGS_DIRECTORY, [
    ...recordings,
    textFile(RECORDINGS_INDEX, JSON.stringify(names)),
  ]);
}
