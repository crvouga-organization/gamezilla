import { Card } from '@heroui/react';
import { commands, sections } from '@platform/experience-harness/guide';
export function Guide({ empty }: { empty: boolean }) {
  return (
    <details className="guide" open={empty}>
      <summary>
        {empty ? 'Start a library' : 'Recording and review guide'}
      </summary>
      <Card>
        <Card.Content>
          <h2>From a fresh checkout</h2>
          <code>bun install --frozen-lockfile --ignore-scripts</code>
          <code>bun run walkthrough:setup</code>
          <code>bun run walkthrough:all</code>
          <p>
            Use <code>bun run walkthrough:review</code> to serve existing
            recordings at 127.0.0.1:4318.
          </p>
          <details>
            <summary>Command reference</summary>
            <dl>
              {commands.map(({ command, description }) => (
                <div key={command}>
                  <dt>
                    <code>bun run {command}</code>
                  </dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
          </details>
          {sections.map((section) => (
            <details key={section.title}>
              <summary>{section.title}</summary>
              {section.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </details>
          ))}
        </Card.Content>
      </Card>
    </details>
  );
}
