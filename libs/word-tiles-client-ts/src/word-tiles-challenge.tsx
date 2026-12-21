import { challengeMode } from '@libs/word-tiles-shared-ts/word-tiles-settings';
import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import type { WordTilesDraft } from './word-tiles-draft';

function answersPlay(draft: WordTilesDraft): boolean {
  return (
    draft.props.interactive && draft.props.hand !== null && !draft.submitting()
  );
}

function challengeRisk(ruleset: string, answering: boolean): string {
  switch (challengeMode(ruleset)) {
    case 'double':
      return answering
        ? t`If every word is valid, you lose your turn.`
        : t`If every word is valid, the challenger loses their turn.`;
    case 'five':
      return t`If every word is valid, the player earns five extra points.`;
    default:
      return t`There is no penalty for challenging a valid word.`;
  }
}

export type PendingPlay = {
  readonly draft: WordTilesDraft;
  readonly words: string;
  readonly points: number;
  readonly ruleset: string;
};

function ChallengeMessage(props: PendingPlay) {
  return (
    <Section
      purpose="unit"
      dataSet={{ testid: `${props.draft.props.testId}-offer` }}
    >
      <Narrative purpose="conclusion" update="urgent">
        {answersPlay(props.draft)
          ? t`${props.words} for ${props.points} points. Accept it or challenge it?`
          : t`${props.words} for ${props.points} points, waiting to be accepted or challenged.`}
      </Narrative>
      <Narrative purpose="guidance">
        {t`A successful challenge removes the play.`}{' '}
        {challengeRisk(props.ruleset, answersPlay(props.draft))}
      </Narrative>
    </Section>
  );
}

function ChallengeAnswers(props: { draft: WordTilesDraft }) {
  return (
    <Section purpose="wordActions" name={t`Answer the play`}>
      <Section purpose="heading">
        <Section purpose="workspace">
          <Action
            scope="step"
            label={t`Accept play`}
            disabled={props.draft.submitting()}
            dataSet={{ testid: props.draft.props.testId + '-accept' }}
            run={() => props.draft.submit('accept')}
          />
        </Section>
        <Action
          purpose="alternative"
          label={t`Challenge words`}
          disabled={props.draft.submitting()}
          dataSet={{ testid: props.draft.props.testId + '-challenge' }}
          run={() => props.draft.submit('challenge')}
        />
      </Section>
    </Section>
  );
}

export type ChallengeOffer = {
  readonly message: JSX.Element;
  readonly answers: JSX.Element | null;
};

export function challengeOffer(play: PendingPlay): ChallengeOffer {
  const answers = answersPlay(play.draft) ? (
    <ChallengeAnswers draft={play.draft} />
  ) : null;
  const message = (
    <ChallengeMessage
      draft={play.draft}
      words={play.words}
      points={play.points}
      ruleset={play.ruleset}
    />
  );
  return { message, answers };
}
