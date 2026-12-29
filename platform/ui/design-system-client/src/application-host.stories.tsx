import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AppPreferences } from './app-preferences-internal';
import { ActiveJourney, DeviceFeedback } from './application-host';
import { Preferences } from './preferences';

const meta = {
  id: 'foundations-application-preferences',
  title: 'Foundations/AppPreferences',
  component: AppPreferences,
  tags: ['autodocs'],
} satisfies Meta<typeof AppPreferences>;
export default meta;

/** Device settings persist inside this visit without changing the parent document. */
export const Embedded: StoryObj = {
  render: () => {
    const kv = new KvImplInMemory();
    const motion = createMotionPreference(true);
    return (
      <AppPreferences kv={kv} motion={motion} location="embedded">
        <DeviceFeedback opening={() => false}>
          <ActiveJourney history="local">
            <Preferences scope="device" />
            <Preferences scope="sound" />
          </ActiveJourney>
        </DeviceFeedback>
      </AppPreferences>
    );
  },
};
