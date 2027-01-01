import { ScrollView } from '@platform/ui-client/scroll-view';
import { useUiCue } from '@platform/ui-client/theme-context';
import {
  type CardSuit,
  CardTable,
  type CardTableAction,
  type CardTableCard,
  type CardTableHandCard,
  type CardTablePass,
  type CardTableProps,
  type CardTableSeat,
} from '@product/game-board-ui-client/card-table';
import './guide.css';
import { createMemo, For, Show } from 'solid-js';
import { createHeartsInput } from './input';

export type { CardSuit };
export type PlayingCard = CardTableCard;
export type DealAction = CardTableAction;
export type Passing = CardTablePass;
export type Participant = Omit<CardTableSeat, 'position'> & {
  readonly turnOffset: 0 | 1 | 2 | 3;
};

export type MoonChoicePrompt = {
  readonly title: string;
  readonly subtitle: string;
  readonly addLabel: string;
  readonly subLabel: string;
  readonly onAdd: () => void;
  readonly onSub: () => void;
  readonly addTestId: string;
  readonly subTestId: string;
};

type HandCard = Omit<CardTableHandCard, 'points'> & {
  readonly result?:
    | {
        readonly kind: 'penalty' | 'bonus' | 'trick';
        readonly value: number;
        readonly label: string;
      }
    | undefined;
};

type Deal = Pick<
  CardTableProps,
  | 'testId'
  | 'label'
  | 'handLabel'
  | 'handInstruction'
  | 'handWaiting'
  | 'onCard'
  | 'action'
> & {
  readonly guide?:
    | { readonly label: string; readonly notes: readonly string[] }
    | undefined;
  readonly book?: Scorebook | undefined;
  readonly diamondDeck?: boolean;
  readonly revision: string;
  readonly seats: readonly Participant[];
  readonly hand: readonly HandCard[];
  readonly history: NonNullable<CardTableProps['hearts']>['pile'];
  readonly confirm: DealAction | undefined;
  readonly scoresLabel: string;
  readonly announcement: string;
  readonly showAnnouncement: boolean;
  readonly watching: boolean;
  readonly playingTricks: boolean;
  readonly removeLabel: (name: string) => string;
  readonly pass: Passing | undefined;
  readonly sweep?: string | undefined;
  readonly moonChoice?: MoonChoicePrompt | undefined;
};

const clockwise = ['bottom', 'left', 'top', 'right'] as const;

function handRenderer() {
  const rendered = new WeakMap<HandCard, CardTableHandCard>();
  return (card: HandCard): CardTableHandCard => {
    const result = card.result;
    if (!result) return card;
    const previous = rendered.get(card);
    if (previous) return previous;
    const mark = (result.kind === 'penalty' ? '+' : '') + String(result.value);
    const next = { ...card, points: { mark, label: result.label } };
    rendered.set(card, next);
    return next;
  };
}

function MoonChoiceCard(props: {
  readonly testId: string;
  readonly prompt: MoonChoicePrompt;
}) {
  const cue = useUiCue();
  return (
    <section
      data-hearts-moon-choice=""
      data-testid={`${props.testId}-moon-choice`}
      aria-label={props.prompt.title}
    >
      <div data-hearts-moon-header="">
        <strong>{props.prompt.title}</strong>
        <p>{props.prompt.subtitle}</p>
      </div>
      <div data-hearts-moon-actions="">
        <button
          type="button"
          data-hearts-moon-btn="add"
          data-testid={props.prompt.addTestId}
          onClick={() => {
            cue('choose');
            props.prompt.onAdd();
          }}
        >
          {props.prompt.addLabel}
        </button>
        <button
          type="button"
          data-hearts-moon-btn="sub"
          data-testid={props.prompt.subTestId}
          onClick={() => {
            cue('choose');
            props.prompt.onSub();
          }}
        >
          {props.prompt.subLabel}
        </button>
      </div>
    </section>
  );
}

function dealData(
  deal: Pick<Deal, 'revision' | 'watching'>
): Record<string, string> {
  return deal.watching
    ? { position: deal.revision, watching: '' }
    : { position: deal.revision };
}

/** Presents a deal from the viewer's seat, including passing, trick review and play confirmation. */
export function HeartsDeal(props: Deal) {
  const input = createHeartsInput();
  const controls = {
    input,
    get remove() {
      return props.removeLabel;
    },
    get confirm() {
      return props.confirm;
    },
    get pile() {
      return props.history;
    },
  };
  const render = handRenderer();
  const hand = createMemo(() => props.hand.map(render));
  const seats = createMemo(() =>
    props.seats.map((seat) => ({
      ...seat,
      position: clockwise[seat.turnOffset],
    }))
  );
  return (
    <div
      data-hearts-shell=""
      data-diamond-deck={props.diamondDeck ? 'on' : 'off'}
    >
      <Show when={props.book}>{(book) => <Progress book={book()} />}</Show>
      <Show when={props.sweep}>
        <strong role="status" data-hearts-sweep="">
          {props.sweep}
        </strong>
      </Show>
      <CardTable
        hearts={controls}
        label={props.label}
        tableSummary={props.scoresLabel}
        testId={props.testId}
        seats={seats()}
        center={props.announcement}
        centerSpokenOnly={!props.showAnnouncement}
        trick={props.playingTricks}
        pass={props.pass}
        hand={hand()}
        handLabel={props.handLabel}
        handInstruction={props.handInstruction}
        handWaiting={props.handWaiting}
        cardTestId={(id) => props.testId + '-card-' + id}
        onCard={props.onCard}
        action={props.action}
        dataSet={dealData(props)}
      />
      <Guide guide={props.guide} />
      <Show when={props.moonChoice}>
        {(prompt) => <MoonChoiceCard testId={props.testId} prompt={prompt()} />}
      </Show>
    </div>
  );
}

function Guide(props: Pick<Deal, 'guide'>) {
  return (
    <Show when={props.guide?.notes.length}>
      <details data-hearts-guide="table">
        <summary>
          <span>{props.guide?.label}</span>
        </summary>
        <ScrollView
          role="region"
          aria-label={props.guide?.label}
          flushEdge={false}
        >
          <For each={props.guide?.notes}>
            {(note, index) => (
              <p
                data-hearts-note={`${index() + 1}/${props.guide?.notes.length}`}
              >
                {note}
              </p>
            )}
          </For>
        </ScrollView>
      </details>
    </Show>
  );
}

export type TrickLink = {
  readonly label: string;
  readonly open: () => boolean;
};

type Scorebook = {
  readonly label: string;
  readonly closeLabel: string;
  readonly totalsLabel: string;
  readonly names: readonly string[];
  readonly rows: readonly {
    readonly label: string;
    readonly scores: readonly number[];
    readonly note: string;
    readonly link?: TrickLink | undefined;
  }[];
};
function ReviewTrick(props: { readonly link: TrickLink }) {
  const cue = useUiCue();
  return (
    <button
      type="button"
      data-hearts-review-trick=""
      onClick={(event) => {
        const details = event.currentTarget.closest('details');
        if (!details || !props.link.open()) return;
        cue('choose');
        details.open = false;
        details.parentElement
          ?.querySelector<HTMLElement>('[data-trick-pile]')
          ?.focus();
      }}
    >
      {props.link.label}
    </button>
  );
}
function Progress(props: { readonly book: Scorebook }) {
  const values = () => props.book.rows.flatMap((row) => row.scores);
  const low = () => Math.min(0, ...values());
  const high = () => Math.max(1, ...values());
  return (
    <details data-hearts-guide="scores">
      <summary>
        <span>{props.book.label}</span>
        <span>{props.book.closeLabel}</span>
      </summary>
      <ScrollView role="region" aria-label={props.book.label} flushEdge={false}>
        <table>
          <thead>
            <tr>
              <th scope="col">{props.book.totalsLabel}</th>
              <For each={props.book.names}>
                {(name) => <th scope="col">{name}</th>}
              </For>
            </tr>
          </thead>
          <tbody>
            <For each={props.book.rows}>
              {(row) => (
                <>
                  <tr>
                    <th scope="row">{row.label}</th>
                    <For each={row.scores}>
                      {(score) => (
                        <td>
                          <meter
                            min={low()}
                            max={high()}
                            value={score}
                            aria-hidden="true"
                          />{' '}
                          {score}
                        </td>
                      )}
                    </For>
                  </tr>
                  <Show when={row.note}>
                    <tr>
                      <td colspan={5}>
                        {row.note}
                        <Show when={row.link}>
                          {(link) => <ReviewTrick link={link()} />}
                        </Show>
                      </td>
                    </tr>
                  </Show>
                </>
              )}
            </For>
          </tbody>
        </table>
      </ScrollView>
    </details>
  );
}
