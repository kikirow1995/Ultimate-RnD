/** While the library is fetched from the account, on a device that doesn't have it yet. */
import { Logo } from '@/components/Brand';
import { Spinner } from '@/components/ui';

export function OpeningScreen() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center" role="status">
      <Logo size={72} />
      <p className="flex items-center gap-2.5 text-[15px] text-fg-muted">
        <Spinner size={16} />
        Opening your library…
      </p>
    </main>
  );
}
