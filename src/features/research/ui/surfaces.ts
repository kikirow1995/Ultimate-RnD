/**
 * Background for bars that float over scrolling content. More opaque than the shared
 * `glass` so text underneath stays out of the way even where the browser can't blur it
 * (Chromium skips backdrop blur inside a parent that is animating its opacity).
 */
export const FROSTED = 'bg-bg-elev/94 backdrop-blur-xl backdrop-saturate-150';
