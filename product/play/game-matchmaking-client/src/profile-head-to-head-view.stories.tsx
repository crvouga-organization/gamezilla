import { Region } from '@platform/ui-semantic-client/semantic-section';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import {
  NEVER_PLAYED,
  PLAYED_WITHOUT_A_SCORE,
  RIVALRY,
} from './profile-head-to-head.example';
import { ProfileHeadToHeadView } from './profile-head-to-head-view';
import { HeadToHeadSection } from './profile-match-fallbacks';

const onProfile = createJSXDecorator((Story) => (
  <Region purpose="inspection">
    <HeadToHeadSection name="@morgan">
      <Story />
    </HeadToHeadSection>
  </Region>
));

const meta = {
  id: 'profile-head-to-head',
  title: 'Screens/Profile/Head to head',
  component: ProfileHeadToHeadView,
  args: { state: RIVALRY },
  tags: ['autodocs', 'viewport-responsive'],
  decorators: [onProfile],
  parameters: { appRouter: true },
} satisfies Meta<typeof ProfileHeadToHeadView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every game two people have shared, matched or in a space, as one score. */
export const Rivalry: Story = {};

/** Two people who have not met yet: no row of zeros. */
export const NeverPlayed: Story = { args: { state: NEVER_PLAYED } };

/** A game that scores nobody still counts as time together. */
export const PlayedWithoutAScore: Story = {
  args: { state: PLAYED_WITHOUT_A_SCORE },
};

export const Downloading: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'downloading' } },
};
export const NotOnThisDevice: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'offline' } },
};
export const Failed: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'failed' } },
};
