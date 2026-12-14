import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextField,
} from '@heroui/react';
import { DropZone } from '@heroui-pro/react/drop-zone';
import { useRef, useState } from 'react';
import type { Screen } from '../pkgs/os-server-ts/src/setup-screen';

function KeyId({ value }: { value: string }) {
  return (
    <TextField
      name="keyId"
      defaultValue={value}
      pattern="[A-Z0-9]{10}"
      isRequired
    >
      <Label>Key ID</Label>
      <Input />
      <Description>Copy the ID next to this key in Team Keys.</Description>
      <FieldError />
    </TextField>
  );
}

type Props = {
  name: 'pem' | 'cert';
  keyId?: string;
  saved?: Screen['attachment'];
};
function invalidFile(files: File[], accept: string) {
  const selected = files[0];
  return (
    files.length > 1 ||
    (selected &&
      (!selected.name.toLowerCase().endsWith(accept) ||
        !selected.size ||
        selected.size > 262144))
  );
}
function useFile({ name, saved }: Props) {
  const accept = name === 'pem' ? '.p8' : '.p12';
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState(saved?.name ?? '');
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);
  function select(files: File[]) {
    const target = input.current;
    if (!target) return;
    const selected = files[0];
    const invalid = invalidFile(files, accept);
    const transfer = new DataTransfer();
    if (selected && !invalid) transfer.items.add(selected);
    target.files = transfer.files;
    setFile(invalid ? '' : (selected?.name ?? ''));
    setChanged(true);
    setError(
      invalid ? 'Choose one nonempty ' + accept + ' file up to 256 KiB.' : ''
    );
    target.dispatchEvent(new CustomEvent('input', { bubbles: true }));
  }
  return { accept, input, file, error, changed, select, setError };
}

export function Upload(props: Props) {
  const { name, saved, keyId = '' } = props;
  const state = useFile(props);
  const { accept, input, file, error, changed, select, setError } = state;
  const renamed =
    name === 'pem' && file && !/^AuthKey_[A-Z0-9]{10}\.p8$/.test(file);
  const label = name === 'pem' ? 'Private key' : 'Certificate';
  return (
    <div className="grid gap-2">
      <Label htmlFor={name}>
        {label} ({accept})
      </Label>
      <Input
        ref={input}
        hidden
        tabIndex={-1}
        type="file"
        id={name}
        name={name}
        accept={accept}
        required={!file}
        onInvalid={(e) => {
          e.preventDefault();
          setError('Choose your ' + accept + ' file to continue.');
        }}
        onChange={(e) => select(Array.from(e.target.files ?? []))}
      />
      {saved && !changed && (
        <input type="hidden" name="_attachment" value={saved.revision} />
      )}
      {changed && !file && (
        <input type="hidden" name="_removeFile" value="yes" />
      )}
      <Zone state={state} label={label} />
      {error && (
        <Description role="alert" className="text-danger">
          {error}
        </Description>
      )}
      {renamed && <KeyId value={keyId} />}
    </div>
  );
}
function Zone({
  state,
  label,
}: {
  state: ReturnType<typeof useFile>;
  label: string;
}) {
  const { accept, input, file, select, setError } = state;
  return (
    <DropZone>
      <DropZone.Area
        aria-label={label}
        onDrop={async (event) => {
          const item = event.items[0];
          if (event.items.length !== 1 || item?.kind !== 'file') {
            setError('Drop one ' + accept + ' file.');
            return;
          }
          try {
            select([await item.getFile()]);
          } catch {
            setError('Could not read the file. Choose it again.');
          }
        }}
      >
        <DropZone.Icon />
        <DropZone.Label>
          {file || 'Drop your ' + accept + ' file here'}
        </DropZone.Label>
        <DropZone.Description>
          {file
            ? 'Encrypted on this host'
            : 'Up to 256 KiB · Saved encrypted on this host'}
        </DropZone.Description>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onPress={() => input.current?.click()}
          >
            {file ? 'Replace file' : 'Choose file'}
          </Button>
          {file && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onPress={() => select([])}
            >
              Remove
            </Button>
          )}
        </div>
      </DropZone.Area>
    </DropZone>
  );
}
