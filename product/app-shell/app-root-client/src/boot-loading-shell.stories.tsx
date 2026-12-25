import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { BootLoadingShell } from './boot-loading-shell';

const withViewport = createJSXDecorator((Story) => (
  <ExampleContext subject="launch">
    <Story />
  </ExampleContext>
));

const meta = {
  id: 'screens-shell-boot-loading',
  title: 'Screens/Shell/Boot loading',
  component: BootLoadingShell,
  tags: ['autodocs'],
  decorators: [withViewport],
  parameters: { appRouter: true },
} satisfies Meta<typeof BootLoadingShell>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Status shown when another account opens on this device. */
export const Loading: Story = {};
