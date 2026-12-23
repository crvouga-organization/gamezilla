import { registerUiAgentTools } from '@platform/ui-shell-client/browser-entry';
import { StoryProductShell } from './storybook-shell.example';

export const parameters = { productShell: StoryProductShell };

export const beforeAll = () => registerUiAgentTools();
