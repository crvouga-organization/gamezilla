import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';

const MIN_PART_LENGTH = 262_143;
const PART_LENGTH = MIN_PART_LENGTH + 1;
const SUMMARY = 'text/plain;charset=utf-8';
const DETAIL = 'application/json;charset=utf-8';

type Files = { readonly summary: string; readonly detail: string };
export type DownloadLinks = Files & { readonly release: () => void };

export const exportPart = {
  name: 'personal-data-export',
  input: (text: unknown): text is string =>
    typeof text === 'string' && text.length > 0 && text.length <= PART_LENGTH,
  output: (part: unknown): part is Blob =>
    part instanceof Blob && part.size > 0 && part.size <= 3 * PART_LENGTH,
};

function completeCharacter(text: string, end: number) {
  const last = text.charCodeAt(end - 1);
  return last >= 0xd800 && last <= 0xdbff && end < text.length ? end - 1 : end;
}

async function encode(
  actor: ActorRef<string, Blob>,
  text: string,
  type: string,
  signal: AbortSignal
) {
  const parts: Blob[] = [];
  let start = 0;
  const maxParts = Math.ceil(text.length / MIN_PART_LENGTH);
  for (let index = 0; index < maxParts && start < text.length; index++) {
    const end = completeCharacter(
      text,
      Math.min(text.length, start + PART_LENGTH)
    );
    const part = await actor.ask(text.slice(start, end), { signal });
    if (part.size < end - start || part.size > 3 * (end - start))
      throw new Error('Invalid export part length');
    parts.push(part);
    start = end;
  }
  if (start !== text.length) throw new Error('Incomplete export');
  return new Blob(parts, { type });
}

function inline(files: Files): DownloadLinks {
  return {
    summary: `data:${SUMMARY},${encodeURIComponent(files.summary)}`,
    detail: `data:${DETAIL},${encodeURIComponent(files.detail)}`,
    release() {},
  };
}

export function inlineDownloads(files: Files): DownloadLinks | null {
  return files.detail.length + files.summary.length < PART_LENGTH ||
    typeof URL.createObjectURL !== 'function' ||
    typeof URL.revokeObjectURL !== 'function'
    ? inline(files)
    : null;
}

function objectLinks(files: Files, summary: Blob, detail: Blob): DownloadLinks {
  const urls: string[] = [];
  const release = () => {
    for (const url of urls) URL.revokeObjectURL(url);
  };
  try {
    const summaryUrl = URL.createObjectURL(summary);
    urls.push(summaryUrl);
    const detailUrl = URL.createObjectURL(detail);
    urls.push(detailUrl);
    return { summary: summaryUrl, detail: detailUrl, release };
  } catch {
    release();
    return inline(files);
  }
}

export async function prepareDownloads(
  files: Files,
  signal: AbortSignal
): Promise<DownloadLinks | null> {
  if (signal.aborted) return null;
  const actor = openRemoteActor(exportPart);
  if (actor) {
    try {
      const summary = await encode(actor, files.summary, SUMMARY, signal);
      const detail = await encode(actor, files.detail, DETAIL, signal);
      if (signal.aborted) return null;
      return objectLinks(files, summary, detail);
    } catch {
      if (signal.aborted) return null;
    } finally {
      actor.stop();
    }
  }
  if (signal.aborted) return null;
  return objectLinks(
    files,
    new Blob([files.summary], { type: SUMMARY }),
    new Blob([files.detail], { type: DETAIL })
  );
}
