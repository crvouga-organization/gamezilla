import { seedPeople } from '@libs/app-root-client-ts/app-people.example';
import {
  AppStory,
  type AppStoryProps,
} from '@libs/app-root-client-ts/app-story.example';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import type { JSX } from '@solidjs/web';
import { type ExampleRoom, exampleRoomTransport } from './space-room.example';
import { createSpacesClient } from './sub-client';

const SPACES_AND_PROFILE = [
  PROFILE_CLIENT,
  createSpacesClient({ registry: { games: [], clients: [] } }),
];

/** The app at a spaces screen, with some spaces' rooms running. */
export function spacesApp(
  app: Partial<Omit<AppStoryProps, 'env' | 'subs'>> & {
    readonly rooms?: readonly ExampleRoom[] | undefined;
  } = {}
): () => JSX.Element {
  const { rooms = [], ...shown } = app;
  return () => (
    <AppStory
      path="/"
      signedIn
      data={[seedPeople]}
      {...shown}
      subs={SPACES_AND_PROFILE}
      env={(env) => ({ room: exampleRoomTransport(rooms, env) })}
    />
  );
}
