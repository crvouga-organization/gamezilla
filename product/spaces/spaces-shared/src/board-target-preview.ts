import { createMessageNamespace } from '@platform/message-shared/message';

type BoardTargetPreview = {
  readonly gameId: string;
  readonly side: string;
  readonly target: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const boardTargetPreview = createMessageNamespace('board-target-preview');

export const PreviewBoardTarget = boardTargetPreview(
  'show',
  (value): value is BoardTargetPreview =>
    isRecord(value) &&
    typeof value['gameId'] === 'string' &&
    value['gameId'].length > 0 &&
    value['gameId'].length <= 256 &&
    typeof value['side'] === 'string' &&
    value['side'].length > 0 &&
    value['side'].length <= 32 &&
    (value['target'] === null ||
      (typeof value['target'] === 'string' &&
        value['target'].length > 0 &&
        value['target'].length <= 64))
);
