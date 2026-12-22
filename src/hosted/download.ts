/** Saving a file from inside Claude, where a page can't download anything by itself. */
import { toast } from '@/stores/ui';
import { claudeFor, codeOf } from './claude';

export async function saveFile(data: Blob, filename: string): Promise<boolean> {
  const downloads = await claudeFor('downloads');
  if (!downloads) {
    toast({ tone: 'danger', title: 'Files can’t be saved here', description: 'Open Ultimate R&D on claude.ai or in the Claude app and try again.' });
    return false;
  }
  try {
    await downloads.save({ filename, data });
    return true;
  } catch (err) {
    const code = codeOf(err);
    // They said no: that needs no comment.
    if (code === 'declined' || code === 'cancelled') return false;
    toast({
      tone: 'danger',
      title: 'The file wasn’t saved',
      description: code === 'rate_limited' ? 'Claude allows only a few files at a time. Wait a moment, then try again.' : 'Try again in a moment. If it keeps happening, open the page in a browser.',
    });
    return false;
  }
}
