import { companionRecordingFiles } from '@platform/tts-shared/companion-recording-files';

const files = await companionRecordingFiles();

export function isRecordingsIndex(url: RequestInfo | URL): boolean {
  return String(url).endsWith('/index.json');
}

export function answerRecording(url: RequestInfo | URL): Response {
  return isRecordingsIndex(url)
    ? Response.json(files)
    : new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } });
}
