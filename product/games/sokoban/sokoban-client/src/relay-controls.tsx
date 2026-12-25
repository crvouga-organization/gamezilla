import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { ReplayControls } from '@product/sokoban-board-client/relay-replay';
import { RelayFloor } from '@product/sokoban-board-client/warehouse';
import {
  type RelayAction,
  type RelayRun,
  relayRows,
} from '@product/sokoban-shared/relay-room';
import { powered, readDepot } from '@product/sokoban-shared/relay-rules';
import { createMemo, createSignal, Show } from 'solid-js';

type Options = {
  run: RelayRun;
  identity: string;
  send: (action: RelayAction) => void;
  close: () => void;
};
export function RelayControls(props: Options) {
  const { t } = useLingui();
  const turn = () => props.run.frame.turn;
  const send = (action: RelayAction) => {
    props.send(action);
    props.close();
  };
  const [preview, setPreview] = createSignal(-1);
  return (
    <Show
      when={preview() === props.run.revision}
      fallback={
        <Section purpose="responses">
          <Action
            purpose="alternative"
            label={turn() === undefined ? t`Take turns` : t`Play freely`}
            run={() => send({ type: 'turns' })}
          />
          <Show when={turn() === props.run.players.indexOf(props.identity)}>
            <Action
              purpose="alternative"
              label={t`Pass turn`}
              run={() => send({ type: 'pass' })}
            />
          </Show>
          <Action
            purpose="alternative"
            label={t`Set checkpoint`}
            run={() => send({ type: 'checkpoint' })}
          />
          <Action
            purpose="alternative"
            label={t`Restore checkpoint`}
            disabled={!props.run.checkpoint}
            run={() => send({ type: 'restore' })}
          />
          <Action
            purpose="alternative"
            label={t`Rewind`}
            disabled={!props.run.history.length}
            run={() => setPreview(props.run.revision)}
          />
        </Section>
      }
    >
      <History
        run={props.run}
        restore={(index) => send({ type: 'rewind', index })}
        cancel={() => setPreview(-1)}
      />
    </Show>
  );
}
function History(props: {
  run: RelayRun;
  restore: (index: number) => void;
  cancel: () => void;
}) {
  const { t } = useLingui();
  const board = createMemo(() => readDepot(relayRows(props.run)));
  const last = () => props.run.history.length;
  const [index, setIndex] = createSignal(last());
  const frame = () => props.run.history[index()] ?? props.run.frame;
  return (
    <Section purpose="play">
      <RelayFloor
        board={board()}
        frame={frame()}
        revision={index()}
        powered={powered(board(), frame())}
        players={[null, null]}
        identity=""
        disabled
        solved={false}
        walkEnabled={false}
        onDirection={() => undefined}
        onSquare={() => undefined}
      />
      <Narrative
        purpose="body"
        update="event"
      >{t`Move ${frame().moves} · Pushes ${frame().pushes}`}</Narrative>
      <ReplayControls relay index={index()} end={last()} seek={setIndex} />
      <Section purpose="responses">
        <Action
          purpose="primary"
          label={t`Resume here`}
          disabled={index() === last()}
          run={() => props.restore(index())}
        />
        <Action
          purpose="alternative"
          label={t`Cancel rewind`}
          run={props.cancel}
        />
      </Section>
    </Section>
  );
}
