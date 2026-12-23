import type { ConfigService } from '@product/auth-shared/config-service-types';
import { defineContext } from '@platform/solid-context-client/define-context';

const context = defineContext<ConfigService>('ConfigService');
export const ConfigServiceProvider = context.Provider;
export const useConfigService = context.use;
