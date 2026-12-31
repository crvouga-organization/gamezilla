export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_MB = 25;
export const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;
export const MAX_VIDEO_SOURCE_BYTES = 250 * 1024 * 1024;
const MAX_ATTACHMENT_NAME_LENGTH = 120;
export const UNKNOWN_ATTACHMENT_TYPE = 'application/octet-stream';
const VIDEO_EXTENSION = /\.(mp4|mov|webm|m4v|mkv|avi|ogv|3gp)$/i;
const IMAGE_EXTENSION = /\.(png|jpe?g|webp|heic|heif|avif|gif|bmp|tiff?)$/i;
const MEDIA_TYPE =
  /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;
export function attachmentName(claimed: string): string {
  const name = Array.from(claimed.split(/[\\/]/).pop() ?? '')
    .filter((character) => character >= ' ' && character !== '\u007f')
    .join('')
    .trim();
  return name === '' ? 'file' : name.slice(0, MAX_ATTACHMENT_NAME_LENGTH);
}

export function attachmentType(claimed: string): string {
  const type = claimed.split(';')[0]?.trim().toLowerCase() ?? '';
  return MEDIA_TYPE.test(type) ? type : UNKNOWN_ATTACHMENT_TYPE;
}

export function isVideoAttachment(contentType: string, name: string): boolean {
  const type = attachmentType(contentType);
  if (type.startsWith('video/')) return true;
  return (
    type === UNKNOWN_ATTACHMENT_TYPE &&
    VIDEO_EXTENSION.test(attachmentName(name))
  );
}

export function isImageCandidate(contentType: string, name: string): boolean {
  const type = attachmentType(contentType);
  if (type === 'image/svg+xml') return false;
  if (type.startsWith('image/')) return true;
  return (
    type === UNKNOWN_ATTACHMENT_TYPE &&
    IMAGE_EXTENSION.test(attachmentName(name))
  );
}

export type AttachmentFile = {
  readonly name: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
};

export type Attachment = {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
  readonly url: string;
};
