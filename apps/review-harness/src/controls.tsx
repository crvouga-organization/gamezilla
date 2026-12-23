import { Chip } from '@heroui/react';
import { NativeSelect } from '@heroui-pro/react/native-select';
import { Segment } from '@heroui-pro/react/segment';
import type { Manifest } from '@platform/experience-harness/contracts';
export const media = (m: Manifest, file: string) =>
  '/media/' + m.run + '/' + file;
export const clock = (at: number) =>
  Math.floor(at / 60) + ':' + String(Math.floor(at % 60)).padStart(2, '0');
type Choice = {
  label: string;
  value: string;
  items: Record<string, string>;
  select: (value: string) => void;
};
export function Choice({ label, value, items, select }: Choice) {
  return (
    <NativeSelect>
      <NativeSelect.Trigger
        aria-label={label}
        value={value}
        onChange={(e) => select(e.target.value)}
      >
        {Object.entries(items).map(([key, title]) => (
          <NativeSelect.Option key={key} value={key}>
            {title}
          </NativeSelect.Option>
        ))}
      </NativeSelect.Trigger>
    </NativeSelect>
  );
}
export function Switcher({ label, value, items, select }: Choice) {
  return (
    <div className="switch">
      <Segment
        aria-label={label}
        selectedKey={value}
        onSelectionChange={(key) => select(String(key))}
      >
        {Object.entries(items).map(([id, title]) => (
          <Segment.Item key={id} id={id}>
            {title}
          </Segment.Item>
        ))}
      </Segment>
    </div>
  );
}
export function Badge({ value }: { value: string }) {
  return (
    <Chip
      size="sm"
      variant="soft"
      color={
        ['human-approved', 'verified', 'pass'].includes(value)
          ? 'success'
          : ['failed', 'fail', 'changes requested'].includes(value)
            ? 'danger'
            : ['missing', 'stale', 'unverified', 'infrastructure'].includes(
                  value
                )
              ? 'warning'
              : 'default'
      }
    >
      {value}
    </Chip>
  );
}
