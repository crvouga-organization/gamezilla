import { InTurn } from '@platform/clock-client/in-turn';
import { TEST_HOOKS_ENABLED } from '@product/app-config-shared/test-hooks';
import { gameSessionChoiceSchema } from '@product/game-session-shared/game-session-choice';
import { SessionConformance } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { gameSessionCanMove } from './game-session-can-move';
import type { GameSessionReview } from './use-game-session-review';
import type { GameSessionScreenModel } from './use-game-session-screen';

type TestProps = {
  model: GameSessionScreenModel;
  review: GameSessionReview;
};

type TestReceipt = { request: string; reason: string; pending: boolean };

function createTestAttempt(model: GameSessionScreenModel) {
  const [request, setRequest] = createSignal('');
  const [receipt, setReceipt] = createSignal<TestReceipt>({
    request: '',
    reason: '',
    pending: false,
  });
  const attempt = async (): Promise<void> => {
    const raw = request();
    setReceipt({ request: raw, reason: '', pending: true });
    try {
      await model.attempt(gameSessionChoiceSchema.parse(JSON.parse(raw)));
      setReceipt({ request: raw, reason: '', pending: false });
    } catch (cause) {
      setReceipt({
        request: raw,
        reason: cause instanceof Error ? cause.message : 'choice failed',
        pending: false,
      });
    }
  };
  return { request, setRequest, receipt, attempt };
}

function testGates(props: TestProps) {
  const { model, review } = props;
  return {
    create: model.canCreate(),
    configure: model.canConfigure(),
    invite: model.canInvite(),
    bot: model.canBot(),
    start: model.canStart(),
    cancel: model.canCancel(),
    join: model.canJoin(),
    watch: model.watchDecision().allowed,
    play: model.canPlay(),
    move: gameSessionCanMove(model, review),
  };
}

function testPrivateSetup(model: GameSessionScreenModel) {
  return model.privateSetup.has()
    ? {
        arranged: model.privateSetup.draft(),
        own: model.privateSetup.own(),
      }
    : null;
}

function testReadout(props: TestProps, receipt: TestReceipt): string {
  const { model, review } = props;
  const latest = model.visible().current;
  return JSON.stringify({
    ...model.games(),
    cancelled: latest?.status === 'cancelled' ? latest : null,
    error: model.error() || review.error(),
    myId: model.myId(),
    members: model.members(),
    settled: model.settled(),
    receipt,
    connected: model.connected(),
    displayFen: review.fen(),
    reviewPly: review.displayedPly(),
    live: review.live(),
    mySide: model.mySide(),
    waiting: model.waiting(),
    privateSetup: testPrivateSetup(model),
    ownHand: model.ownHand(),
    ownCommitment: model.ownCommitment(),
    away: model.away(),
    gates: testGates(props),
  });
}

/** Observations of the rendered room state; omitted from end-user bundles. */
export function GameSessionTest(props: TestProps): JSX.Element {
  const { request, setRequest, receipt, attempt } = createTestAttempt(
    props.model
  );
  return (
    <Show when={TEST_HOOKS_ENABLED}>
      <InTurn>
        <SessionConformance
          request={request()}
          change={setRequest}
          send={attempt}
          observation={testReadout(props, receipt())}
        />
      </InTurn>
    </Show>
  );
}
