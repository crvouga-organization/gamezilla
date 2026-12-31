import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { defaultMarkdownParser, schema } from 'prosemirror-markdown';
import { DOMSerializer } from 'prosemirror-model';
import styles from '../markdown-editor/markdown-editor.module.css';
import { cleanMarkdownNode } from '../safe-markdown';

/** Render the same Markdown document used by the editor without authored HTML. */
export function MarkdownContent(props: {
  value: string;
  dataSet?: ComponentDataSet;
}) {
  let host: HTMLDivElement | undefined;
  createSteadyEffect(
    () => cleanMarkdownNode(defaultMarkdownParser.parse(props.value)),
    (doc) => {
      host?.replaceChildren(
        DOMSerializer.fromSchema(schema).serializeFragment(doc.content)
      );
    }
  );
  return (
    <div
      ref={host}
      class={[
        'text text-sm leading-relaxed break-words',
        { [styles['content'] ?? '']: true },
      ]}
      {...dataAttrs({ component: 'MarkdownContent', ...props.dataSet })}
    />
  );
}
