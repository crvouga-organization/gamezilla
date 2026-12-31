import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { type Deferred, deferredModule } from '@platform/async-shared/deferred';
import { pauseAfterFailures } from '@platform/async-shared/until-it-works';
import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import { useFrameWork } from '@platform/clock-client/display-refresh';
import { useOptionalTimers } from '@platform/clock-client/solid';
import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import type { AvatarStyle } from '@product/profile-shared/dicebear-styles';
import {
  DEFAULT_STYLE_KEY,
  loadAvatarStyle,
  styleKeyOrDefault,
  styleNamed,
} from '@product/profile-shared/dicebear-styles';
import {
  type Accessor,
  createRoot,
  createSignal,
  getOwner,
  onCleanup,
} from 'solid-js';
import { avatarContract, type PortraitRequest } from './avatar-actor';

const AVATAR_RENDERER = deferredModule(
  () => import('@product/profile-shared/profile-dicebear')
);

const RENDERER = '__renderer__';

const arrivals = new WeakMap<Promise<unknown>, Accessor<boolean>>();
function awaitArtwork(asset: Promise<unknown>, onError?: () => void) {
  let ready = arrivals.get(asset);
  if (!ready) {
    const [settled, finish] = createRoot(() => createSignal(false));
    ready = settled;
    arrivals.set(asset, ready);
    void asset.then(
      () => finish(true),
      () => {
        onError?.();
        finish(true);
      }
    );
  }
  ready();
}

type Setback = {
  readonly failures: number;
  readonly pause: Promise<void> | undefined;
};

const setbacks = createBoundedCache<string, Setback>(64);

function pauseBeforeTryingAgain(
  id: string,
  timers: ReturnType<typeof useOptionalTimers>
): void {
  const failures = (setbacks.get(id)?.failures ?? 0) + 1;
  const { promise: pause, resolve } = Promise.withResolvers<void>();
  setbacks.set(id, { failures, pause });
  timers?.setTimeout(() => {
    setbacks.set(id, { failures, pause: undefined });
    resolve();
  }, pauseAfterFailures(failures));
}

function whenHere<T>(id: string, part: Deferred<T>): T | undefined {
  const here = part.peek();
  if (here !== undefined) return here;
  const timers = getOwner() === null ? undefined : useOptionalTimers();
  awaitArtwork(setbacks.get(id)?.pause ?? part.load(), () =>
    pauseBeforeTryingAgain(id, timers)
  );
  return undefined;
}

const portraitImages = createBoundedCache<string, string>(128);

export function avatarStyle(key: string): AvatarStyle | undefined {
  return whenHere(styleKeyOrDefault(key), styleNamed(key));
}

function avatarRenderer() {
  return whenHere(RENDERER, AVATAR_RENDERER);
}

export function avatarStyleSettled(key: string): boolean {
  const styleReady =
    avatarStyle(key) !== undefined || setbacks.has(styleKeyOrDefault(key));
  const rendererReady =
    avatarRenderer() !== undefined || setbacks.has(RENDERER);
  return styleReady && rendererReady;
}

type Request = {
  readonly controller: AbortController;
  readonly finished: Promise<void>;
  readers: number;
};

const MAX_PORTRAITS = 48;

function portraitQueue() {
  const pending = new Map<string, Request>();
  const failed = createBoundedCache<string, true>(128);
  let actor: ActorRef<PortraitRequest, string> | null = null;

  function start(key: string, input: PortraitRequest) {
    actor ??= openRemoteActor(avatarContract);
    if (!actor) return;
    const controller = new AbortController();
    const { signal } = controller;
    const finished = actor
      .ask(input, { signal })
      .then(
        (svg) => {
          if (!signal.aborted) portraitImages.set(key, svg);
        },
        () => {
          if (!signal.aborted) failed.set(key, true);
        }
      )
      .finally(() => {
        pending.delete(key);
        if (!pending.size) {
          actor?.stop();
          actor = null;
        }
      });
    const request = { controller, finished, readers: 0 };
    pending.set(key, request);
    return request;
  }

  return (key: string, input: PortraitRequest) => {
    if (failed.has(key)) return false;
    let job = pending.get(key);
    if (
      !job &&
      (pending.size >= MAX_PORTRAITS ||
        (actor?.pending() ?? 0) >= MAX_PORTRAITS)
    ) {
      const first = pending.values().next().value;
      if (first) awaitArtwork(first.finished);
      return true;
    }
    job ??= start(key, input);
    if (!job) return false;
    observeArtwork(job);
    return true;
  };
}

function observeArtwork(job: Request) {
  job.readers++;
  if (getOwner()) {
    onCleanup(() => {
      job.readers--;
      if (job.readers === 0) job.controller.abort();
    });
  }
  awaitArtwork(job.finished);
}

const requestPortrait = portraitQueue();
const local = createBoundedCache<string, Request>(MAX_PORTRAITS);

function schedulePortrait(key: string, draw: () => string) {
  if (!getOwner()) return false;
  const existing = local.peek(key);
  if (existing) {
    observeArtwork(existing);
    return true;
  }
  if (local.size() >= MAX_PORTRAITS) {
    const oldest = local.keys()[0];
    const first = oldest && local.peek(oldest);
    if (first) awaitArtwork(first.finished);
    return true;
  }
  const work = useFrameWork();
  if (!work) return false;
  const controller = new AbortController();
  const { promise, resolve } = Promise.withResolvers<void>();
  const job = { controller, finished: promise, readers: 0 };
  local.set(key, job);
  function finish() {
    local.delete(key);
    resolve();
  }
  function cancel() {
    remove?.();
    finish();
  }
  const remove = work.submit({
    kind: 'refresh',
    checkpoints: 2,
    run() {
      try {
        controller.signal.removeEventListener('abort', cancel);
        portraitImages.set(key, draw());
      } finally {
        finish();
      }
    },
  });
  controller.signal.addEventListener('abort', cancel, { once: true });
  observeArtwork(job);
  return true;
}

export function renderAvatarSvg(
  config: AvatarConfig,
  size: number
): string | undefined {
  const input = { size, config: JSON.stringify(config) };
  const key = size + ':' + input.config;
  const cached = portraitImages.get(key);
  if (cached !== undefined) return cached;
  if (requestPortrait(key, input)) return undefined;
  const style = avatarStyle(config.style);
  const renderer = avatarRenderer();
  if (style === undefined || renderer === undefined) return undefined;
  const draw = () => renderer.profileAvatarSvg(style, config, size);
  if (schedulePortrait(key, draw)) return undefined;
  const svg = draw();
  portraitImages.set(key, svg);
  return svg;
}

export async function prefetchAvatarStyles(): Promise<void> {
  await Promise.all([
    loadAvatarStyle(DEFAULT_STYLE_KEY),
    AVATAR_RENDERER.load(),
  ]);
}
