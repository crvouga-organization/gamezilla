import type { FeedbackEventId } from './sounds.generated';

export type SemanticSoundTier =
  | 'silent'
  | 'whisper'
  | 'tactile'
  | 'action'
  | 'outcome'
  | 'attention'
  | 'celebration';

export type SemanticSoundCategory =
  | 'chrome'
  | 'navigation'
  | 'control'
  | 'selection'
  | 'toggle'
  | 'slider'
  | 'action'
  | 'mutation'
  | 'destructive'
  | 'validation'
  | 'connectivity'
  | 'presence'
  | 'social'
  | 'tabletop'
  | 'cards'
  | 'naval'
  | 'arcade'
  | 'puzzle'
  | 'match'
  | 'ambience';

export type SemanticComparisonPair = {
  readonly id: string;
  readonly title: string;
  readonly principle: string;
  readonly events: readonly [
    FeedbackEventId,
    FeedbackEventId,
    ...FeedbackEventId[],
  ];
};

export type EncodedEventSpec =
  `${SemanticSoundTier}|${SemanticSoundCategory}|${string}|${string}`;

export const SEMANTIC_EVENT_CODES: Readonly<
  Record<FeedbackEventId, EncodedEventSpec>
> = {
  'ui.tab': 'silent|chrome|Tab switch|Switch tabs without audio chatter.',
  'ui.modal-open': 'silent|chrome|Modal open|Open dialog or sheet quietly.',
  'ui.modal-close':
    'silent|chrome|Modal close|Dismiss dialog or sheet quietly.',
  'ui.menu-open':
    'silent|chrome|Menu open|Reveal popover or overflow menu quietly.',
  'ui.picker-open':
    'silent|chrome|Picker open|Expand select or combobox list quietly.',
  'ui.expand':
    'silent|chrome|Expand section|Reveal disclosure content quietly.',
  'ui.collapse':
    'silent|chrome|Collapse section|Fold disclosure content quietly.',
  'ui.cancel':
    'silent|chrome|Cancel / Dismiss|Dismiss dialog, notice, or choice quietly.',
  'ui.info':
    'silent|chrome|Info notice|Passive informational toast without sound clutter.',
  'ui.toast':
    'silent|chrome|Neutral toast|Ambient neutral status toast without clutter.',
  'ui.validation-success':
    'silent|validation|Field became valid|Silent recovery while typing so forms never spam chimes.|250',
  'ui.forward':
    'whisper|navigation|Navigate forward|Advance into a link, row, or deeper view.',
  'ui.back':
    'whisper|navigation|Navigate back|Return to the previous view with a symmetric softer voice.',
  'ui.page-forward':
    'whisper|navigation|Page / step forward|Step forward through pages or move history.',
  'ui.page-back':
    'whisper|navigation|Page / step back|Step backward through pages or move history symmetrically.',
  'ui.tick':
    'whisper|slider|Slider detent tick|Subtle mechanical notch while scrubbing a slider.|45',
  'ui.step-up':
    'whisper|slider|Stepper increment|Increment a numeric value with a subtly rising notch.',
  'ui.step-down':
    'whisper|slider|Stepper decrement|Decrement a numeric value with a subtly falling notch.',
  'ui.press':
    'tactile|control|Routine press|Quiet press on a ghost button, card, or list row.',
  'ui.press-secondary':
    'tactile|control|Secondary press|Neutral or secondary button press.',
  'ui.pick':
    'tactile|selection|Pick option|Select an item from a menu, chip, segment, or list.',
  'ui.choose':
    'tactile|selection|Choose filter|Choose a value inside a chip group.',
  'ui.picker-select':
    'tactile|selection|Picker selection|Select a value from a Select or Combobox.',
  'ui.commit':
    'tactile|slider|Slider settle|Release a slider to commit with a gentle settle click.',
  'ui.toggle-on':
    'tactile|toggle|Toggle on|Enable a switch with a crisp ascending micro-click.',
  'ui.toggle-off':
    'tactile|toggle|Toggle off|Disable a switch with a softer descending settle click.',
  'ui.check-on':
    'tactile|toggle|Check on|Check a checkbox with the ascending toggle-on voice.',
  'ui.check-off':
    'tactile|toggle|Check off|Uncheck a checkbox with the descending toggle-off voice.',
  'ui.press-primary':
    'action|action|Primary press|Deliberate press on a primary call-to-action button.',
  'ui.press-destructive':
    'action|destructive|Destructive press|Grounded low-register tactile press for dangerous triggers.',
  'ui.retry':
    'action|action|Retry action|Explicitly retry a failed operation or refresh.',
  'ui.confirm':
    'action|action|Confirm dialog|Explicitly confirm a non-destructive modal decision.',
  'ui.success':
    'outcome|mutation|Action succeeded|Calm positive confirmation for completed saves and changes.|250',
  'ui.copy':
    'outcome|mutation|Copied to clipboard|Consistent crisp confirmation whenever text or a link is copied.|250',
  'ui.drop-accepted':
    'outcome|mutation|File drop accepted|Confirm a valid file drop or upload.|250',
  'ui.space-joined':
    'outcome|social|Joined space|Confirm joining a shared live space.|250',
  'ui.space-left':
    'outcome|destructive|Left / ended space|Grounded low-register close when leaving or ending a space.|250',
  'ui.delete':
    'outcome|destructive|Deleted / destructive complete|Firm non-cheerful closing latch for deletions and destructive completions.|250',
  'ui.archive':
    'outcome|destructive|Archived item|Grounded low-register settle when archiving content.|250',
  'ui.friend-request-sent':
    'outcome|social|Friend request sent|Confirm sending a friend invitation.|250',
  'ui.friend-request-declined':
    'outcome|destructive|Friend request declined|Quietly settle a declined request with a grounded tone.|250',
  'ui.connection-restored':
    'outcome|connectivity|Connection restored|Warm reassuring ascending resolve when connectivity returns.|250',
  'ui.warning':
    'attention|validation|Warning / locked|Calm amber single-pulse nudge for locked controls or cautionary alerts.|250',
  'ui.error':
    'attention|validation|Error / failure|Warm muted two-note descending refusal for failed actions.|250',
  'ui.validation-error':
    'attention|validation|Validation error|Soft descending refusal when a form field becomes invalid.|250',
  'ui.drop-rejected':
    'attention|validation|File drop rejected|Soft refusal when an unsupported file is dropped.|250',
  'ui.connection-lost':
    'attention|connectivity|Connection lost|Calm hollow descending signal when connectivity drops.|250',
  'ui.notification':
    'attention|social|Incoming notification|Gentle ascending D-major chime for an arriving notification.|250',
  'ui.friend-request-accepted':
    'attention|social|Friend request accepted|Warm ascending notification chime when friendship is confirmed.|250',
  'ui.space-person-joined':
    'attention|presence|Person joined space|Soft two-note plucked arrival cue when someone enters your space.|250',
  'ui.space-person-left':
    'attention|presence|Person left space|Softer descending departure cue when someone leaves your space.|250',
  'ui.friend-online':
    'attention|presence|Friend came online|Bright quiet double pluck when a friend starts a live space.|250',
  'ui.friend-offline':
    'attention|presence|Friend went offline|Quiet settling interval when a friend leaves live presence.|250',
  'game.clock-tick':
    'silent|match|Clock tick|Silent steady clock progression; only low-time warnings sound.',
  'game.countdown-tick':
    'silent|match|Countdown tick|Silent intermediate countdown beats.',
  'game.deselect':
    'silent|tabletop|Deselect piece|Clearing piece selection stays calm and silent.',
  'game.steer':
    'silent|arcade|Arcade steer|High-frequency directional steering stays silent.',
  'game.sonar-ping':
    'whisper|naval|Sonar lock|Subtle naval sonar ping when targeting coordinates.',
  'game.select':
    'tactile|tabletop|Select piece|Light tactile pick when selecting a piece or tile.',
  'game.move':
    'outcome|tabletop|Piece move|Warm oak (dark) or crisp resin (light) piece movement.',
  'game.place':
    'outcome|tabletop|Place piece|Set down a piece onto the tabletop board.',
  'game.castle':
    'outcome|tabletop|Castle|Double-piece clack for castling in chess.',
  'game.push':
    'outcome|tabletop|Push crate|Wooden scrape and thud when pushing a crate or obstacle.',
  'game.drop': 'outcome|tabletop|Drop disc|Tumbling piece drop down a column.',
  'game.land':
    'outcome|tabletop|Piece land|Solid landing thud when a dropped piece settles.',
  'game.wall-placed':
    'outcome|tabletop|Wall placed|Wooden plank placement in Quoridor.',
  'game.pawn-jump':
    'outcome|tabletop|Pawn jump|Crisp hop clack when jumping an opponent pawn.',
  'game.tile-place':
    'outcome|tabletop|Tile placed|Crisp resin tile placement onto the board.',
  'game.tile-remove':
    'outcome|tabletop|Tile removed|Resin tile lifted back off the board.',
  'game.path-extend':
    'outcome|puzzle|Path extended|Light glass bead tap as a path extends.',
  'game.path-cut':
    'outcome|puzzle|Path cut|Soft cloth brush when cutting a path back.',
  'game.card-deal':
    'outcome|cards|Card dealt|Card sliding smoothly across felt.',
  'game.card-pass': 'outcome|cards|Card passed|Cards slid to another player.',
  'game.card-play':
    'outcome|cards|Card played|Crisp playing card snap onto the trick table.',
  'game.trick-taken':
    'outcome|cards|Trick gathered|Cards swept together when a trick is won.',
  'game.ship-place':
    'outcome|naval|Ship placed|Wooden naval piece placed onto fleet grid.',
  'game.ship-rotate':
    'outcome|naval|Ship rotated|Soft cloth swivel when rotating a vessel.',
  'game.shot-fired':
    'outcome|naval|Shot fired|Metallic launch knock for an outgoing battery shot.',
  'game.miss':
    'outcome|naval|Shot missed|Soft ocean splash for a missed naval shot.',
  'game.serve':
    'outcome|arcade|Ball served|Resonant glass chime launching an arcade rally.',
  'game.bounce-paddle':
    'outcome|arcade|Paddle bounce|Crisp light tap on paddle contact.',
  'game.bounce-wall':
    'outcome|arcade|Wall bounce|Metallic ricochet on arena boundary contact.',
  'game.your-turn':
    'outcome|match|Your turn|Gentle warm wood pulse signaling turn handoff.',
  'game.searching':
    'outcome|match|Searching for match|Soft ascending chime when entering matchmaking queue.',
  'game.search-stopped':
    'outcome|match|Stopped searching|Soft descending tone when leaving matchmaking queue.',
  'game.draw-offer':
    'outcome|match|Draw offered|Polite warm wood pulse announcing a draw offer.',
  'game.puzzle-hint':
    'outcome|puzzle|Puzzle hint|Gentle single wood pulse revealing a hint.',
  'game.capture':
    'attention|tabletop|Piece capture|Heavy oak impact or sharp resin clack on capture.',
  'game.check':
    'attention|tabletop|Check|Clear resonant fifth tension chime alerting check.',
  'game.promote':
    'attention|tabletop|Pawn promotion|Ascending harmonic shimmer when promoting a pawn.',
  'game.hit':
    'attention|naval|Hull hit|Heavy metallic impact confirming a direct hit.',
  'game.sunk':
    'attention|naval|Vessel sunk|Deep muffled naval crunch when a ship sinks.',
  'game.hearts-broken':
    'attention|cards|Hearts broken|Tension chime announcing hearts are broken.',
  'game.queen-of-spades':
    'attention|cards|Queen of Spades|Dramatic tension chime when the Queen of Spades drops.',
  'game.crash': 'attention|arcade|Crash|Sharp metallic collision impact.',
  'game.danger':
    'attention|arcade|Danger alert|Tension chime signaling imminent hazard.',
  'game.point':
    'attention|arcade|Point scored|Short ascending fifth chime for scoring a point.',
  'game.combo':
    'attention|puzzle|Combo step|Rising D-pentatonic ladder note advancing with streak.',
  'game.crate-home':
    'attention|puzzle|Crate on target|Rising pentatonic dyad as each crate locks onto its goal.',
  'game.pair-connected':
    'attention|puzzle|Pair connected|Rising pentatonic dyad as each color pair connects.',
  'game.word-accepted':
    'attention|puzzle|Word accepted|Rising pentatonic confirmation for a valid played word.',
  'game.puzzle-correct':
    'attention|puzzle|Correct puzzle move|Rising pentatonic bell dyad confirming the right line.',
  'game.refused':
    'attention|validation|Illegal / refused move|Consistent muted wooden descending nudge across every game.',
  'game.puzzle-wrong':
    'attention|puzzle|Wrong puzzle move|Non-punitive descending nudge for an incorrect puzzle move.',
  'game.word-rejected':
    'attention|puzzle|Word rejected|Soft descending nudge for an invalid word.',
  'game.low-on-time':
    'attention|match|Low on time|Calm double wooden clock pulse warning of low clock.',
  'game.countdown-final':
    'attention|match|Final countdown|Double wooden clock pulse on final countdown threshold.',
  'game.time-expired':
    'attention|match|Time expired|Decisive wooden clock signal when time runs out.',
  'game.match-found':
    'attention|match|Match found|Warm tabletop bell announcing an incoming match.',
  'game.game-start':
    'attention|match|Game started|Warm tabletop bell opening play.',
  'game.fleet-ready':
    'attention|naval|Fleet ready|Warm bell confirming fleet deployment is ready.',
  'game.rematch':
    'attention|match|Rematch started|Warm bell starting a fresh rematch.',
  'game.opponent-joined':
    'attention|presence|Opponent joined|Soft arrival chime when an opponent joins the table.',
  'game.opponent-left':
    'attention|presence|Opponent left|Soft departure tone when an opponent disconnects.',
  'game.spectator-joined':
    'attention|presence|Spectator joined|Soft arrival chime when a spectator enters.',
  'game.rating-gain':
    'attention|match|Rating gained|Short ascending chime celebrating rating increase.',
  'game.rating-loss':
    'attention|match|Rating decreased|Gentle descending tone for rating adjustment.',
  'game.checkmate':
    'celebration|match|Checkmate|Decisive wooden harmonic resolution ending a chess game.',
  'game.win':
    'celebration|match|Victory|Warm D-major tabletop victory cadence at full ceiling.',
  'game.lose':
    'celebration|match|Defeat|Gentle non-punitive descending cadence for loss.',
  'game.draw':
    'celebration|match|Draw|Balanced two-note bell cadence for an agreed draw.',
  'game.stalemate':
    'celebration|match|Stalemate|Quiet suspended wood and bell cadence for stalemate.',
  'game.resign':
    'celebration|match|Resign|Calm descending wooden cadence closing a resigned match.',
  'game.game-end':
    'celebration|match|Game ended|Warm closing bell concluding a completed board game.',
  'game.puzzle-solved':
    'celebration|puzzle|Puzzle solved|Crisp resolving D-major chord completing a puzzle.',
  'game.pack-completed':
    'celebration|puzzle|Pack completed|Uplifting ascending celebration finishing a puzzle pack.',
  'game.shoot-the-moon':
    'celebration|cards|Shot the Moon|Grand celebratory cadence for shooting the moon in Hearts.',
  'ambience.battleship-ocean':
    'whisper|ambience|Ocean waves ambience|Seamless calm ocean loop mastered far below effects and speech.',
};

function isFeedbackEventId(value: string): value is FeedbackEventId {
  return Object.hasOwn(SEMANTIC_EVENT_CODES, value);
}

export const SEMANTIC_EVENT_IDS: readonly FeedbackEventId[] =
  Object.keys(SEMANTIC_EVENT_CODES).filter(isFeedbackEventId);

export const SEMANTIC_COMPARISON_PAIRS: readonly SemanticComparisonPair[] = [
  {
    id: 'nav-symmetry',
    title: 'Navigation: Forward vs Back',
    principle:
      'Symmetric whisper-level cues: forward advances crisply, back returns with a warmer lower tap.',
    events: ['ui.forward', 'ui.back'],
  },
  {
    id: 'page-symmetry',
    title: 'Pagination & History: Page Forward vs Page Back',
    principle:
      'Stepping through pages or game moves sounds balanced in both directions.',
    events: ['ui.page-forward', 'ui.page-back'],
  },
  {
    id: 'toggle-direction',
    title: 'Switches & Checkboxes: On vs Off',
    principle:
      'Rising micro-click for On, softer descending settle click for Off.',
    events: ['ui.toggle-on', 'ui.toggle-off', 'ui.check-on', 'ui.check-off'],
  },
  {
    id: 'stepper-direction',
    title: 'Number Stepper: Step Up vs Step Down',
    principle:
      'Micro-detents reflect direction with subtle ascending vs descending pitch.',
    events: ['ui.step-up', 'ui.step-down'],
  },
  {
    id: 'slider-vs-destructive',
    title: 'Slider Settle vs Destructive Delete',
    principle:
      'Releasing a slider plays a gentle settle detent, distinct from destructive drops or deletions.',
    events: ['ui.tick', 'ui.commit', 'ui.press-destructive', 'ui.delete'],
  },
  {
    id: 'button-hierarchy',
    title: 'Button Hierarchy: Routine -> Primary -> Destructive',
    principle:
      'Quiet routine tap, confident primary switch, grounded low destructive press.',
    events: [
      'ui.press',
      'ui.press-secondary',
      'ui.press-primary',
      'ui.press-destructive',
    ],
  },
  {
    id: 'outcomes-contrast',
    title: 'Outcomes: Success vs Destructive vs Warning vs Error',
    principle:
      'Positive confirm, grounded destructive close, amber warning nudge, muted error refusal.',
    events: ['ui.success', 'ui.delete', 'ui.warning', 'ui.error'],
  },
  {
    id: 'connectivity-pair',
    title: 'Connectivity: Lost vs Restored',
    principle:
      'Important connection transitions are audible, calm, and unmistakably directional.',
    events: ['ui.connection-lost', 'ui.connection-restored'],
  },
  {
    id: 'space-social',
    title: 'Spaces & Presence: Join vs Leave',
    principle:
      'Your own space transitions stay distinct from ambient presence cues.',
    events: [
      'ui.space-joined',
      'ui.space-left',
      'ui.space-person-joined',
      'ui.space-person-left',
    ],
  },
  {
    id: 'friend-presence',
    title: 'Friend Presence: Online vs Offline',
    principle:
      'Bright quiet pluck for friends coming online; gentle settling interval going offline.',
    events: ['ui.friend-online', 'ui.friend-offline'],
  },
  {
    id: 'refusal-consistency',
    title: 'Refusal Consistency: UI Error vs Game Refused',
    principle:
      'Illegal moves and UI errors share the exact same balanced non-punitive level.',
    events: ['ui.error', 'game.refused', 'game.puzzle-wrong'],
  },
  {
    id: 'gameplay-escalation',
    title: 'Gameplay Escalation: Move -> Capture -> Check -> Checkmate -> Win',
    principle:
      'Smooth dynamic arc from routine tabletop contact up to full-ceiling victory cadence.',
    events: [
      'game.move',
      'game.capture',
      'game.check',
      'game.checkmate',
      'game.win',
    ],
  },
];
