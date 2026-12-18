import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Upload } from 'lucide-react';
import { isFileDrag } from '../logic/dnd';

/**
 * Accept files dragged from the operating system anywhere on the page. Folder cards that
 * handle their own file drops stop the event, so the page only gets the rest; while a dialog
 * is open the page ignores drops.
 */
export function useFileDropZone(onFiles: (files: File[]) => void, enabled: boolean): boolean {
  const [active, setActive] = useState(false);
  const cb = useRef(onFiles);
  cb.current = onFiles;

  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    // Dialogs (like the importer) take their own drops.
    const dialogOpen = () => !!document.querySelector('[role="dialog"]');
    const enter = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer) || dialogOpen()) return;
      depth++;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setActive(false);
    };
    // Capture: always reset, even when a folder card handles the drop itself.
    const reset = () => {
      depth = 0;
      setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      e.preventDefault();
      if (dialogOpen()) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) cb.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', reset, true);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', reset, true);
      window.removeEventListener('drop', drop);
    };
  }, [enabled]);

  return active;
}

/** Visual cue while files hover over the page (does not block drops on folder cards). */
export function FileDropOverlay({ active, destination }: { active: boolean; destination: string }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="pointer-events-none fixed inset-0 z-[60] p-3 lg:left-[var(--sidebar-w)]"
          aria-hidden
        >
          <div className="flex h-full items-end justify-center rounded-[28px] border-2 border-dashed border-accent/70 bg-accent/[0.06] pb-10">
            <div className="flex items-center gap-2.5 rounded-full bg-accent-gradient px-5 py-3 text-[14.5px] font-semibold text-on-accent shadow-glow">
              <Upload size={18} strokeWidth={2.4} />
              Drop to import into {destination}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
