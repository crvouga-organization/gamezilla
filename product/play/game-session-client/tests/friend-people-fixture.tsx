import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { SpaceGameInvites } from '@product/spaces-client/space-management-context';
import { SpaceMemberRosterView } from '@product/spaces-client/space-member-roster-view';
import { createMemo } from 'solid-js';
import { FrameScenario } from './frame-fixture';

export function mountWithPeople(
  props: () => GameSessionScreenViewProps,
  width: 390 | 1440 = 390
) {
  const time = createHarnessClock();
  renderWithI18n(() => {
    const state = createMemo(props);
    return (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width, height: 900 }}>
          <SpaceGameInvites>
            <FrameScenario session={state} mode="vs-human" />
            <SpaceMemberRosterView
              onInvited={() => {}}
              members={(state().opponents ?? []).map(
                ({ person: id, plainName: name }) => ({
                  actor: { id, clientId: id },
                  person: { id, name, avatarConfig: null, bot: false },
                  isYou: false,
                  devices: {
                    count: 1,
                    here: false,
                    controller: 'other' as const,
                  },
                  idle: false,
                  isHost: false,
                })
              )}
            />
          </SpaceGameInvites>
        </TaskContext>
      </ClockProvider>
    );
  });
}
