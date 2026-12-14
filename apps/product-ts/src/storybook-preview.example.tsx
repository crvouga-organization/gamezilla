import { registerUiAgentTools } from '@pkgs/ui-shell-client-ts/opening';
import { StoryProductShell } from './storybook-shell.example';

export const parameters = { productShell: StoryProductShell };

export const beforeAll = () => registerUiAgentTools();
