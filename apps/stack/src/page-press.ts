// @io-wall-ok timers

import { watchPress } from './press-watch';

export const pagePress = watchPress(window, (run) => {
  setTimeout(run, 0);
});
