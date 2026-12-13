import type { WebKeyboardEventLike } from '@pkgs/ui-root-shared-ts/match';

type Key = Pick<
  WebKeyboardEventLike,
  'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'
>;
type Command =
  | 'previous'
  | 'next'
  | 'run'
  | 'advance'
  | 'dismiss'
  | 'pick'
  | 'indent'
  | 'native';
type Mode = 'editing' | 'suggesting' | 'dismissed';

function enter(event: Key, mode: Mode, mac: boolean): Command {
  if (event.repeat) return 'native';
  if (event.metaKey || event.ctrlKey) {
    const run = mac ? event.metaKey : event.ctrlKey;
    return run && !event.shiftKey ? 'run' : 'native';
  }
  if (event.shiftKey) return 'advance';
  return mode === 'suggesting' ? 'pick' : 'native';
}

function edit(event: Key, mode: Mode): Command {
  if (event.key === 'Escape') return 'dismiss';
  if (event.key === 'Tab') {
    if (mode === 'dismissed' || event.repeat) return 'native';
    return mode === 'suggesting' ? 'pick' : 'indent';
  }
  if (mode !== 'suggesting') return 'native';
  if (event.key === 'ArrowDown') return 'next';
  return event.key === 'ArrowUp' ? 'previous' : 'native';
}

export function queryCommand(event: Key, mode: Mode, mac: boolean): Command {
  if (event.altKey) return 'native';
  if (event.key === 'Enter') return enter(event, mode, mac);
  if (event.shiftKey || event.metaKey || event.ctrlKey) return 'native';
  return edit(event, mode);
}
