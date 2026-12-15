import type { Recipe } from './kit';
import { bars, bells, click, cloth, key, recipe, softs, swish } from './kit';
import { brasses, chimes, plucks, woodKnock } from './parts-harmonic';

const NAVIGATION: readonly Recipe[] = [
  recipe('navigation.click', 'touch', 'Default button press', [
    cloth(120, 45, 700, { gain: 0.55 }),
    key(175, 42, 0, 0.78),
  ]),
  recipe('navigation.clickPrimary', 'touch', 'Primary call to action', [
    key(205, 50, 0, 0.85),
    cloth(140, 48, 800, { gain: 0.45 }),
    ...plucks(['D5'], 0, 52, { startMs: 6, gain: 0.45 }),
  ]),
  recipe('navigation.clickSecondary', 'touch', 'Secondary or ghost button', [
    cloth(108, 44, 650, { gain: 0.65 }),
    key(148, 40, 0, 0.65),
  ]),
  recipe('navigation.clickDestructive', 'touch', 'Destructive action button', [
    woodKnock(118, 68, 0, 0.82),
    cloth(90, 76, 880, { gain: 0.55 }),
    click(2200, 0, 0.3),
  ]),
  recipe('navigation.tabSwitch', 'control', 'A tab becomes the selected one', [
    cloth(132, 52, 650, { gain: 0.78 }),
    key(165, 40, 0, 0.55),
    ...plucks(['E5'], 0, 44, { startMs: 4, gain: 0.35 }),
  ]),
  recipe('navigation.pageForward', 'touch', 'Move to the next page', [
    swish(1250, 75, 22, { gain: 0.65 }),
    cloth(132, 42, 650, { gain: 0.45 }),
  ]),
  recipe('navigation.pageBack', 'touch', 'Move to the previous page', [
    swish(900, 75, 40, { gain: 0.65 }),
    cloth(105, 42, 600, { gain: 0.45 }),
  ]),
  recipe('navigation.back', 'touch', 'Go back one screen', [
    cloth(110, 46, 650, { gain: 0.75 }),
    key(135, 42, 0, 0.6),
  ]),
  recipe('navigation.forward', 'touch', 'Go forward one screen', [
    cloth(140, 42, 750, { gain: 0.7 }),
    key(178, 38, 0, 0.68),
  ]),
  recipe('navigation.modalOpen', 'control', 'A dialog opens', [
    swish(960, 140, 55, { gain: 0.58 }),
    cloth(130, 68, 650, { gain: 0.7 }),
    ...plucks(['D5'], 0, 65, { startMs: 18, gain: 0.35 }),
  ]),
  recipe('navigation.modalClose', 'control', 'A dialog closes', [
    swish(680, 115, 25, { gain: 0.55 }),
    cloth(95, 65, 580, { gain: 0.72 }),
  ]),
  recipe('navigation.dropdownOpen', 'control', 'A menu opens', [
    swish(1080, 90, 35, { gain: 0.6 }),
    cloth(135, 48, 680, { gain: 0.68 }),
  ]),
  recipe('navigation.dropdownSelect', 'touch', 'A menu item is chosen', [
    cloth(132, 46, 700, { gain: 0.72 }),
    key(172, 40, 0, 0.65),
  ]),
  recipe('navigation.accordionExpand', 'control', 'A section expands', [
    swish(980, 110, 45, { gain: 0.6 }),
    cloth(125, 54, 650, { gain: 0.65 }),
  ]),
  recipe('navigation.accordionCollapse', 'control', 'A section collapses', [
    swish(720, 95, 25, { gain: 0.55 }),
    cloth(100, 52, 580, { gain: 0.65 }),
  ]),
];

const FORMS: readonly Recipe[] = [
  recipe('forms.checkboxOn', 'touch', 'A box is checked', [
    cloth(138, 40, 700, { gain: 0.58 }),
    key(192, 40, 0, 0.78),
  ]),
  recipe('forms.checkboxOff', 'touch', 'A box is cleared', [
    cloth(105, 40, 620, { gain: 0.65 }),
    key(135, 40, 0, 0.65),
  ]),
  recipe('forms.radioSelect', 'touch', 'A radio option is chosen', [
    cloth(132, 40, 680, { gain: 0.65 }),
    key(175, 38, 0, 0.72),
  ]),
  recipe('forms.toggleOn', 'control', 'A switch turns on', [
    cloth(138, 46, 700, { gain: 0.65 }),
    key(195, 44, 4, 0.78),
  ]),
  recipe('forms.toggleOff', 'control', 'A switch turns off', [
    cloth(105, 46, 620, { gain: 0.65 }),
    key(135, 44, 4, 0.7),
  ]),
  recipe('forms.sliderTick', 'touch', 'A slider passes a step', [
    click(3300, 0, 0.48),
    key(225, 20, 0, 0.65),
  ]),
  recipe('forms.sliderCommit', 'touch', 'A slider is released', [
    cloth(132, 44, 700, { gain: 0.65 }),
    key(178, 42, 0, 0.7),
  ]),
  recipe('forms.validationSuccess', 'control', 'A field passes its check', [
    ...plucks(['F#5', 'A5'], 48, 80, { gain: 0.78 }),
  ]),
  recipe('forms.validationError', 'control', 'A field fails its check', [
    woodKnock(128, 62, 0, 0.75),
    ...softs(['E4', 'D4'], 56, 88, { startMs: 12, gain: 0.72 }),
  ]),
  recipe('forms.pickerOpen', 'control', 'A picker opens', [
    swish(1020, 100, 40, { gain: 0.6 }),
    cloth(130, 52, 650, { gain: 0.7 }),
  ]),
  recipe('forms.pickerSelect', 'control', 'A picker value is chosen', [
    cloth(135, 46, 700, { gain: 0.65 }),
    key(180, 42, 0, 0.72),
  ]),
  recipe('forms.stepperUp', 'touch', 'A value steps up', [
    cloth(142, 38, 700, { gain: 0.6 }),
    key(190, 38, 0, 0.72),
  ]),
  recipe('forms.stepperDown', 'touch', 'A value steps down', [
    cloth(110, 38, 620, { gain: 0.6 }),
    key(142, 38, 0, 0.72),
  ]),
];

const FEEDBACK: readonly Recipe[] = [
  recipe('feedback.success', 'feedback', 'An action succeeded', [
    ...chimes(['D5', 'A5'], 62, 130, { gain: 0.86 }),
    cloth(135, 46, 700, { gain: 0.35 }),
  ]),
  recipe('feedback.successSubtle', 'feedback', 'A quiet success', [
    ...plucks(['A5'], 0, 95, { gain: 0.8 }),
    cloth(130, 42, 700, { gain: 0.38 }),
  ]),
  recipe('feedback.failureSubtle', 'feedback', 'A quiet failure', [
    ...softs(['E4', 'D4'], 62, 110, { gain: 0.78 }),
  ]),
  recipe('feedback.warning', 'feedback', 'Something needs attention', [
    ...chimes(['E5', 'E5'], 115, 135, { gain: 0.85, brightness: 0.75 }),
  ]),
  recipe('feedback.error', 'feedback', 'An error occurred', [
    woodKnock(132, 68, 0, 0.75),
    ...softs(['F#4', 'D4'], 84, 145, { startMs: 12, gain: 0.8 }),
  ]),
  recipe('feedback.info', 'feedback', 'A neutral notice', [
    ...plucks(['E5', 'A5'], 64, 110, { gain: 0.78 }),
  ]),
  recipe('feedback.confirmation', 'feedback', 'A choice is confirmed', [
    key(180, 42, 0, 0.68),
    ...plucks(['A5'], 0, 82, { startMs: 8, gain: 0.72 }),
  ]),
  recipe('feedback.cancel', 'feedback', 'An action is cancelled', [
    cloth(102, 54, 600, { gain: 0.58 }),
    ...softs(['E4', 'D4'], 48, 78, { startMs: 8, gain: 0.68 }),
  ]),
  recipe('feedback.retry', 'feedback', 'An action is tried again', [
    key(172, 42, 0, 0.72),
    ...plucks(['D5', 'E5'], 52, 85, { startMs: 8, gain: 0.68 }),
  ]),
];

const NOTIFICATIONS: readonly Recipe[] = [
  recipe('notifications.notification', 'message', 'A new notification', [
    ...chimes(['A5', 'D6'], 105, 250, { gain: 0.85 }),
    ...plucks(['D5'], 0, 140, { gain: 0.42 }),
  ]),
];

const SOCIAL: readonly Recipe[] = [
  recipe(
    'social.friendRequestReceived',
    'message',
    'A friend request arrives',
    [
      ...chimes(['F#5', 'A5', 'D6'], 85, 220, { gain: 0.82 }),
      ...plucks(['D5'], 0, 140, { gain: 0.4 }),
    ]
  ),
  recipe(
    'social.friendRequestAccepted',
    'message',
    'A friend request is accepted',
    [
      ...bars(['D5', 'F#5', 'A5'], 76, 170, { gain: 0.78 }),
      ...chimes(['D6'], 0, 360, { startMs: 220, gain: 0.88 }),
    ]
  ),
  recipe('social.friendOnline', 'message', 'A friend started playing', [
    ...plucks(['A5', 'D6'], 82, 180, { gain: 0.82 }),
  ]),
  recipe('social.friendOffline', 'message', 'A friend stopped playing', [
    ...softs(['D5', 'A4'], 95, 175, { gain: 0.76 }),
  ]),
  recipe(
    'social.friendRequestDeclined',
    'message',
    'A friend request is declined',
    [...softs(['A4', 'E4'], 110, 190, { gain: 0.78 })]
  ),
  recipe('social.roomJoined', 'message', 'You joined a room', [
    swish(920, 110, 40, { gain: 0.45 }),
    cloth(130, 55, 650, { gain: 0.62 }),
    ...plucks(['D5', 'A5'], 60, 105, { startMs: 18, gain: 0.65 }),
  ]),
  recipe('social.roomLeft', 'message', 'You left a room', [
    cloth(100, 55, 600, { gain: 0.65 }),
    ...softs(['A4', 'D4'], 62, 95, { startMs: 16, gain: 0.6 }),
  ]),
  recipe('social.playerJoined', 'message', 'A player joined', [
    ...plucks(['A5', 'B5'], 62, 125, { gain: 0.82 }),
    click(3400, 0, 0.28),
  ]),
  recipe('social.playerLeft', 'message', 'A player left', [
    ...softs(['F#5', 'E5'], 68, 110, { gain: 0.76 }),
  ]),
];

const MULTIPLAYER: readonly Recipe[] = [
  recipe('multiplayer.matchmakingFound', 'message', 'An opponent was found', [
    ...brasses(['D4', 'A4'], 0, 380, { startMs: 0, gain: 0.45 }),
    ...bars(['D5', 'F#5', 'A5'], 75, 165, { gain: 0.8 }),
    ...chimes(['D6'], 0, 420, { startMs: 230, gain: 0.9 }),
  ]),
  recipe('multiplayer.countdownTick', 'play', 'One beat of a countdown', [
    click(3200, 0, 0.42),
    ...bars(['A5'], 0, 72, { gain: 0.88, brightness: 0.85 }),
  ]),
  recipe('multiplayer.countdownFinal', 'play', 'The last beat of a countdown', [
    ...bars(['D6'], 0, 175, { brightness: 0.92, gain: 0.88 }),
    ...chimes(['D6', 'F#6'], 35, 280, { gain: 0.72 }),
  ]),
  recipe('multiplayer.gameStarting', 'message', 'A game is about to begin', [
    swish(2100, 240, 160, { gain: 0.48 }),
    ...bars(['D5', 'A5', 'D6'], 85, 185, { startMs: 110, gain: 0.84 }),
    ...chimes(['D6'], 0, 320, { startMs: 280, gain: 0.65 }),
  ]),
  recipe('multiplayer.gameEnded', 'message', 'A game has ended', [
    ...bells(['A4', 'F#4', 'D4'], 135, 280, { gain: 0.78 }),
    ...softs(['D4'], 0, 360, { startMs: 270, gain: 0.55 }),
  ]),
  recipe(
    'multiplayer.connectionRestored',
    'message',
    'The connection is back',
    [...chimes(['D5', 'A5'], 72, 160, { gain: 0.84 })]
  ),
  recipe('multiplayer.disconnected', 'feedback', 'The connection dropped', [
    ...softs(['A4', 'D4'], 78, 145, { gain: 0.82 }),
  ]),
  recipe(
    'multiplayer.spectatorJoined',
    'control',
    'A spectator started watching',
    [...plucks(['E5'], 0, 105, { gain: 0.78 }), click(3400, 0, 0.25)]
  ),
];

export const INTERFACE_RECIPES: readonly Recipe[] = [
  ...NAVIGATION,
  ...FORMS,
  ...FEEDBACK,
  ...NOTIFICATIONS,
  ...SOCIAL,
  ...MULTIPLAYER,
];
