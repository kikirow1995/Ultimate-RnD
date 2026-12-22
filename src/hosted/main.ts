/** Entry of the version that runs inside Claude (vite build --mode claude); the ordinary app starts at src/main.tsx. */
import { prepareStorage } from './storage';

void prepareStorage().then(() => import('@/main'));

export {};
