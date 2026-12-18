// STUB — to be replaced by the research-UX agent (D). Keep the export name and props.
/**
 * The big "What do you want to research?" box (home screen): topic input, template chips,
 * "Research" (start now with defaults) and "Customise" (open the composer pre-filled).
 */
export function QuickResearchBox({ autoFocus, className }: { autoFocus?: boolean; className?: string }) {
  return <input autoFocus={autoFocus} className={className} placeholder="What do you want to research?" />;
}
