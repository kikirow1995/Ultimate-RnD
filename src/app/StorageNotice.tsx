/** Shown instead of the app when the library can't be opened: nothing could be read or saved. */
import { DatabaseZap, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui';
import { OPEN_COPY, type OpenProblem } from '@/db/errors';

export function StorageNotice({ problem }: { problem: OpenProblem }) {
  const { title, message } = OPEN_COPY[problem];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-warning-soft text-warning">
        <DatabaseZap size={26} aria-hidden />
      </div>
      <div role="alert">
        <h1 className="font-display text-2xl font-medium text-balance text-fg">{title}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-pretty text-fg-muted">{message}</p>
      </div>
      <Button variant="primary" icon={RotateCcw} className="mt-6" onClick={() => location.reload()}>
        Try again
      </Button>
    </main>
  );
}
