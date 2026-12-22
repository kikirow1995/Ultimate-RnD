/**
 * True in the build that runs inside Claude (`npm run build:claude`), as a private artifact on
 * claude.ai or in the Claude app. There, requests go through the viewer's own Claude plan
 * instead of an API key (src/hosted), and the library is kept with their Claude account.
 *
 * The ordinary build never has this on, and drops the code behind it.
 */
// (Around a dynamic import, write the comparison out: only then does the ordinary build leave the file out.)
export const HOSTED: boolean = import.meta.env.MODE === 'claude';
