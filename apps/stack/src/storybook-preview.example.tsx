import { registerUiAgentTools } from '@product/ui-shell-client/browser-entry';
import { StoryProductShell } from './storybook-shell.example';

export const parameters = { productShell: StoryProductShell };

export const beforeAll = () => registerUiAgentTools();
