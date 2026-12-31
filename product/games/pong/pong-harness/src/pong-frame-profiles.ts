import type { PongFrameProfile } from './pong-frame-probe';

const LAN = { latencyMeanMs: 3, latencyJitterMs: 3, dropProbability: 0 };
const SAME_DEVICE = {
  latencyMeanMs: 0,
  latencyJitterMs: 0,
  dropProbability: 0,
};

export const PONG_FRAME_PROFILES: Readonly<Record<string, PongFrameProfile>> = {
  'bot on a phone': {
    play: 'bot',
    simulatesIn: 'worker',
    network: SAME_DEVICE,
    storageMs: 4,
    timerLateMs: 1,
    messageMs: 1,
    workerRestsMs: 30,
    displayHz: 60,
    frameLateMs: 3,
    frameTimesInMs: 1,
    seconds: 20,
  },
  'bot on a slow phone': {
    play: 'bot',
    simulatesIn: 'worker',
    network: SAME_DEVICE,
    storageMs: 30,
    timerLateMs: 4,
    messageMs: 4,
    workerRestsMs: 60,
    displayHz: 60,
    frameLateMs: 6,
    frameTimesInMs: 1,
    seconds: 20,
  },
  'two devices on one network': {
    play: 'two-devices',
    simulatesIn: 'worker',
    network: LAN,
    storageMs: 10,
    timerLateMs: 2,
    messageMs: 1,
    workerRestsMs: 30,
    displayHz: 60,
    frameLateMs: 3,
    frameTimesInMs: 1,
    seconds: 20,
  },
};

export const PONG_FRAME_SEEDS = [1, 2, 3] as const;
