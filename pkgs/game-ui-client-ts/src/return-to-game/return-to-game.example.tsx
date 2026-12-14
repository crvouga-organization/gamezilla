import { ResumeGame } from '@pkgs/game-ui-client-ts/return-to-game';
import { Avatar } from '@pkgs/ui-root-client-ts/avatar';
import { ExampleRoot } from '@pkgs/ui-root-client-ts/fixtures/example-root';
import { ExampleSection } from '@pkgs/ui-root-client-ts/fixtures/example-section';
import type { JSX } from '@solidjs/web';

export default function ResumeGameExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Docked: an unfinished game">
        <ResumeGame
          scope="application"
          required={false}
          kind="custom"
          onReturn={() => undefined}
        />
      </ExampleSection>
      <ExampleSection title="Docked: a long name wraps, the command stays">
        <ResumeGame
          scope="application"
          required={false}
          kind="matched"
          rival={{
            name: 'Alexandria-Montgomery',
            game: 'Word Tiles',
            profile: <Avatar size="lg" initials="AM" />,
            myTurn: true,
            clock: {
              pace: 'daily',
              figures: 'Score 0 – 10',
              lastMove: 'AERIE h8 10',
            },
          }}
          onReturn={() => undefined}
        />
      </ExampleSection>
      <ExampleSection title="Inline: in place of seeking an opponent">
        <ResumeGame
          scope="matchmaking"
          required
          kind="custom"
          onReturn={() => undefined}
        />
      </ExampleSection>
    </ExampleRoot>
  );
}
