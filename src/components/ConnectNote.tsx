import { Link } from 'wouter';
import { KeyRound } from 'lucide-react';
import { paths } from '@/app/paths';
import { CONNECT_COPY } from '@/stores/connection';

/** Inside a sheet that asks Claude for something, while Claude can't be asked. `what`: "edit with AI". */
export function ConnectNote({ what }: { what: string }) {
  return (
    <div className="flex items-start gap-3 rounded-[16px] border border-line bg-surface-2 p-3.5">
      <KeyRound size={18} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
      <p className="flex-1 text-[13.5px] leading-snug text-fg-muted">
        {CONNECT_COPY.to(what)}{' '}
        <Link href={paths.settings('account')} className="font-semibold text-accent-ink underline-offset-2 hover:underline">
          {CONNECT_COPY.action}
        </Link>
      </p>
    </div>
  );
}
