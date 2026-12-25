// @io-wall-ok clock timers network
import { wallClock } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';

export const cliClock = wallClock;
export const cliHttp = createGlobalHttpClient();
