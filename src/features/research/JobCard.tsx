// STUB — to be replaced by the research-UX agent (D). Keep the export name and props.
import { Link } from 'wouter';
import { paths } from '@/app/paths';
import type { Job } from '@/types';

/** A research run with live progress. card: home rail; row: activity list; mini: sidebar. */
export function JobCard({ job, variant = 'card', className }: { job: Job; variant?: 'card' | 'row' | 'mini'; className?: string }) {
  void variant;
  return (
    <Link href={paths.job(job.id)} className={className}>
      {job.title} — {job.status}
    </Link>
  );
}
