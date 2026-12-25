import {
  storedText,
  type UserWritten,
} from '@product/moderation-shared/user-written';

export function titleText(
  title: UserWritten | string | null | undefined
): string {
  return storedText(title) ?? '';
}
