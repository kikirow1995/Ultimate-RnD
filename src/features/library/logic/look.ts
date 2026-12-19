/** Friendly defaults for a new folder's look: an emoji guessed from its name and an unused colour. */
import type { FolderColor } from '@/types';

const SUGGESTIONS: [RegExp, string][] = [
  [/\b(health|medic|doctor|fitness|clinic)/i, '🩺'],
  [/\b(wellness|wellbeing|meditat|yoga|mindful)/i, '🧘'],
  [/\b(travel|trip|holiday|vacation|journey)/i, '✈️'],
  [/\b(client|customer|partner)/i, '🤝'],
  [/\b(work|jobs?|careers?|office|business)\b/i, '💼'],
  [/\b(financ|money|budget|invest|tax(es)?\b|bank|pension)/i, '💰'],
  [/\b(market|sales|growth|metric|analytic|kpi)/i, '📈'],
  [/\b(reports?|data|stats|statistic)/i, '📊'],
  [/\b(research|science|lab|experiment)/i, '🔬'],
  [/\b(learn|study|course|school|class|universit|lecture)/i, '📚'],
  [/\b(book|reading|novel)/i, '📖'],
  [/\b(ai|ml|llm|robot|machine learning)\b/i, '🤖'],
  [/\b(code|coding|dev|software|engineer|programming|tech)/i, '💻'],
  [/\b(idea|brainstorm|inspiration)/i, '💡'],
  [/\b(goals?|plans?|planning|strategy|strategies|okrs?)\b/i, '🎯'],
  [/\b(project|launch|startup)/i, '🚀'],
  [/\b(home|house|famil|household)/i, '🏠'],
  [/\b(recipe|cook|food|meal|kitchen)/i, '🍳'],
  [/\b(garden|plant)/i, '🌱'],
  [/\b(music|song|band)/i, '🎵'],
  [/\b(designs?|creative|art|arts|artwork|drawings?)\b/i, '🎨'],
  [/\b(photo|camera)/i, '📷'],
  [/\b(film|movie|video)/i, '🎬'],
  [/\b(game|gaming)/i, '🎮'],
  [/\b(legal|law|contract|policy|policies)/i, '⚖️'],
  [/\b(space|astro|planet)/i, '🔭'],
  [/\b(biolog|gene|dna)/i, '🧬'],
  [/\b(psych|brain|mind)/i, '🧠'],
  [/\b(sport|football|soccer|running|workouts?|gym|exercise)/i, '⚽'],
  [/\b(notes?|journal|diary|logs?)\b/i, '📝'],
  [/\b(car|cars|auto|vehicle)\b/i, '🚗'],
  [/\b(pet|pets|dog|dogs|cat|cats)\b/i, '🐾'],
  [/\b(kid|kids|child|baby|parent)/i, '🧒'],
  [/\b(climate|energy|solar|battery)/i, '⚡'],
  [/\b(shop|shopping|buy|purchase)/i, '🛒'],
  [/\b(gift|present)s?\b/i, '🎁'],
  [/\b(maps?|places|locations?|world|geograph)/i, '🗺️'],
  [/\b(security|privacy|password)/i, '🔒'],
  [/\b(archive|old)\b/i, '🗃️'],
  [/\b(coffee|cafe)/i, '☕'],
];

/** An emoji that fits a folder name, or '' when nothing obvious matches. */
export function suggestEmoji(name: string): string {
  const n = name.trim();
  if (n.length < 2) return '';
  for (const [re, emoji] of SUGGESTIONS) if (re.test(n)) return emoji;
  return '';
}

/** Every folder colour, neutral slate first (the same order as FOLDER_COLORS in components/Brand). */
export const FOLDER_PALETTE: FolderColor[] = ['slate', 'red', 'orange', 'amber', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink'];

/**
 * A colour for a new folder: one its siblings don't use yet (never the neutral slate),
 * picked at random so new folders don't all look alike.
 */
export function pickFolderColor(siblingColors: (FolderColor | undefined)[], palette: FolderColor[], rand: () => number = Math.random): FolderColor {
  const options = palette.filter((c) => c !== 'slate');
  const used = new Set(siblingColors);
  const fresh = options.filter((c) => !used.has(c));
  const pool = fresh.length ? fresh : options;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] ?? 'slate';
}
