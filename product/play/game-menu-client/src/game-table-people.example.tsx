import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import { SpacePersonAvatar } from '@product/spaces-client/space-person-view';
import {
  AVERY,
  JORDAN,
  MORGAN,
  ROBIN,
} from '@product/spaces-client/spaces-story.example';
import type { JSX } from '@solidjs/web';

export const STORY_TABLE_PEOPLE = {
  white: AVERY,
  black: JORDAN,
  red: MORGAN,
  blue: ROBIN,
} as const satisfies Record<GameSide, { readonly name: string }>;

export function storyTableName(side: GameSide): string {
  return STORY_TABLE_PEOPLE[side].name;
}

export function StoryTableAvatar(props: {
  readonly side: GameSide;
  readonly purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <SpacePersonAvatar
      person={STORY_TABLE_PEOPLE[props.side]}
      purpose={props.purpose}
    />
  );
}
