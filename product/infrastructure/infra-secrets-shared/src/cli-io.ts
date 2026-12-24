// @io-wall-ok clock timers random network
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';

export const cliClock = wallClock;
export const cliTimers = wallTimers;
export const cliHttp = createGlobalHttpClient();
export const cliCreateId = (): string => crypto.randomUUID();
