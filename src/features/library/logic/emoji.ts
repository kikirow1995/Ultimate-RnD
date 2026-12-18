/** Curated folder emoji (the picker also accepts any typed emoji). */
export const FOLDER_EMOJI: string[] = [
  '📁', '🗂️', '💼', '📊', '📈', '🧾', '🗃️', '🗄️', '📌', '🏷️',
  '🧪', '🔬', '🔭', '🧬', '🧠', '💡', '🧩', '🧭', '🎯', '🚀',
  '📚', '📖', '📝', '✏️', '🗒️', '📜', '🎓', '🏫', '⚖️', '🏛️',
  '💻', '📱', '🤖', '⚙️', '🛠️', '🔒', '🌐', '📡', '🔋', '⚡',
  '💰', '💳', '🏦', '🛒', '🎁', '🏠', '🏢', '🏭', '🏗️', '🚗',
  '✈️', '🗺️', '🌍', '⛰️', '🌊', '🌱', '🌿', '🌸', '🍀', '🐾',
  '🩺', '💊', '🧘', '🏃', '⚽', '🍎', '🥗', '🍳', '☕', '🍷',
  '🎨', '🎵', '🎬', '📷', '🎮', '❤️', '👪', '🧒', '⭐', '✨',
  '🔥', '💎', '☀️', '🌙',
];

/** The first visible character of `input` (keeps multi-codepoint emoji intact). */
export function firstGrapheme(input: string): string {
  const s = input.trim();
  if (!s) return '';
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    for (const part of seg.segment(s)) return part.segment;
  }
  return Array.from(s)[0] ?? '';
}
