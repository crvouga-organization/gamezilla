import { CloseButton, InputGroup } from '@heroui/react';
import { Search } from 'lucide-react';

export function FilterInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly placeholder: string;
  readonly ariaLabel: string;
  readonly className?: string;
}) {
  return (
    <InputGroup fullWidth {...(className ? { className } : {})}>
      <InputGroup.Prefix>
        <Search size={14} className="text-muted" />
      </InputGroup.Prefix>
      <InputGroup.Input
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <InputGroup.Suffix>
          <CloseButton aria-label="Clear search" onPress={() => onChange('')} />
        </InputGroup.Suffix>
      )}
    </InputGroup>
  );
}
