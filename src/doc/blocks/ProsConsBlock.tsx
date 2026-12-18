// STUB — to be replaced by the document-renderer agent. Keep the export name and props.
import type { BlockProps } from './types';

export function ProsConsBlock({ raw }: BlockProps<'proscons'>) {
  return (
    <pre className="my-6 overflow-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-xs text-fg-muted">
      {'proscons'}: {raw}
    </pre>
  );
}
