import { present } from '@platform/assert-shared/present';
import type { BrowserGlobals } from '@platform/browser-model-harness/scripts';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { NOTES_KEY, PERSON_KEY } from '../src/page-script';
import { BROWSER_DEVICE_TARGETS, deviceTarget } from '../src/targets';

type Work = (...args: readonly unknown[]) => unknown;
type Change = (work: Work) => Work;

const isWork = (value: unknown): value is Work => typeof value === 'function';

function changed(target: unknown, name: string, change: Change): object {
  const source = Object(target);
  const work: unknown = Reflect.get(source, name);
  if (!isWork(work)) throw new Error(`the page has no ${name}`);
  return Object.create(source, {
    [name]: { value: change(work.bind(source)) },
  });
}

const onArea =
  (name: 'getItem' | 'setItem' | 'removeItem', change: Change) =>
  (globals: BrowserGlobals): BrowserGlobals => {
    const { own = {} } = globals;
    return {
      ...globals,
      own: Object.defineProperties(
        {},
        {
          ...Object.getOwnPropertyDescriptors(own),
          localStorage: {
            get: () => changed(Reflect.get(own, 'localStorage'), name, change),
          },
        }
      ),
    };
  };

export const onLocks =
  (change: Change) =>
  (globals: BrowserGlobals): BrowserGlobals => {
    const { navigator } = globals;
    const locks: unknown = Reflect.get(Object(navigator), 'locks');
    return {
      ...globals,
      navigator: {
        ...Object(navigator),
        locks: changed(locks, 'request', change),
      },
    };
  };

const deafTo = (types: readonly string[]): Change => {
  const isMissed = (type: unknown): boolean => types.includes(String(type));
  return (listen) =>
    (type, ...rest) =>
      isMissed(type) ? undefined : listen(type, ...rest);
};

const onPage =
  (change: Change) =>
  (globals: BrowserGlobals): BrowserGlobals => {
    const document = changed(globals.document, 'addEventListener', change);
    const view = changed(
      Reflect.get(document, 'defaultView'),
      'addEventListener',
      change
    );
    return {
      ...globals,
      document: Object.create(document, { defaultView: { value: view } }),
    };
  };

const deafOnceLeft = (globals: BrowserGlobals): BrowserGlobals => {
  const state = { hasLeft: false };
  const view: unknown = Reflect.get(Object(globals.document), 'defaultView');
  const listen: unknown = Reflect.get(Object(view), 'addEventListener');
  if (!isWork(listen)) throw new Error('the page has no window');
  const follow = (type: string, hasLeft: boolean): void => {
    const hear = (): void => {
      state.hasLeft = hasLeft;
    };
    Reflect.apply(listen, view, [type, hear]);
  };
  follow('pagehide', true);
  follow('pageshow', false);
  return onPage(
    (request) =>
      (type, hear, ...rest) =>
        request(
          type,
          (event: unknown) =>
            state.hasLeft || typeof hear !== 'function'
              ? undefined
              : hear(event),
          ...rest
        )
  )(globals);
};

export const forDeviceLocks =
  (instead: Change): Change =>
  (request) => {
    const other = instead(request);
    return (name, ...rest) =>
      String(name).startsWith('device:')
        ? other(name, ...rest)
        : request(name, ...rest);
  };

const forKey =
  (key: string, instead: Change): Change =>
  (work) => {
    const other = instead(work);
    return (at, ...rest) =>
      at === key ? other(at, ...rest) : work(at, ...rest);
  };

const LAST_NOTE = /(\d+)\]\}$/u;
const THREE_NOTES = /\d,\d+,\d/u;

const nothing: Change = () => () => undefined;

const refusesALongList: Change = (setItem) => (key, value) => {
  if (THREE_NOTES.test(String(value)))
    throw new DOMException('the area is full', 'QuotaExceededError');
  return setItem(key, value);
};

function defect(
  name: string,
  breaks: string,
  tamper: (globals: BrowserGlobals) => BrowserGlobals
): KnownDefect {
  const [correct] = BROWSER_DEVICE_TARGETS;
  return {
    name,
    breaks: `browser-device.${breaks}`,
    faulty: deviceTarget({ id: `browser-device/kept-values@${name}`, tamper }),
    correct: present(correct, 'the target'),
  };
}

const waitsInLineOnce: Change = (request) => {
  const state = { isWaiting: false };
  return (name, how, ...rest) => {
    const waits = Reflect.get(Object(how), 'ifAvailable') !== true;
    if (!waits || !String(name).startsWith('sync-owner:'))
      return request(name, how, ...rest);
    if (state.isWaiting) return new Promise(() => undefined);
    state.isWaiting = true;
    return request(name, {}, ...rest);
  };
};

export const KEPT_DEFECTS: readonly KnownDefect[] = [
  defect(
    'says-saved-and-keeps-nothing',
    'a-saved-choice-stays',
    onArea('setItem', forKey(NOTES_KEY, nothing))
  ),
  defect(
    'edits-without-a-lock',
    'a-saved-choice-stays',
    onLocks(
      forDeviceLocks(
        () => (name, _how, work) =>
          isWork(work) ? Promise.resolve(work({ name })) : undefined
      )
    )
  ),
  defect(
    'keeps-an-edit-twice',
    'an-edit-happens-once',
    onArea(
      'setItem',
      forKey(
        NOTES_KEY,
        (setItem) => (key, value) =>
          setItem(key, String(value).replace(LAST_NOTE, '$1,$1]}'))
      )
    )
  ),
  defect(
    'forgets-to-sign-out',
    'the-last-sign-in-counts',
    onArea('removeItem', forKey(PERSON_KEY, nothing))
  ),
  defect(
    'refuses-a-long-list',
    'every-tab-saves-again',
    onArea('setItem', forKey(NOTES_KEY, refusesALongList))
  ),
];

export const TAB_DEFECTS: readonly KnownDefect[] = [
  defect(
    'does-not-look-again-on-a-return',
    'every-tab-knows-who-is-signed-in',
    onPage(deafTo(['pageshow']))
  ),
  defect(
    'keeps-the-upload-duty-while-away',
    'a-running-tab-uploads',
    onPage(deafTo(['freeze', 'visibilitychange']))
  ),
  defect(
    'keeps-the-upload-duty-when-left',
    'a-left-page-hands-over-uploads',
    (globals) => onLocks(waitsInLineOnce)(deafOnceLeft(globals))
  ),
  defect(
    'never-gets-its-turn',
    'every-edit-is-answered',
    onLocks(forDeviceLocks(() => () => new Promise(() => undefined)))
  ),
  defect(
    'breaks-when-a-page-returns',
    'no-failure-is-left-alone',
    onPage(
      (listen) =>
        (type, hear, ...rest) =>
          listen(
            type,
            type === 'pageshow'
              ? () => {
                  throw new Error('nobody handles this');
                }
              : hear,
            ...rest
          )
    )
  ),
];
