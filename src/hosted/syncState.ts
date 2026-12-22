/** How keeping the library in the person's Claude account is going (see sync.ts), for the screens. */
import { create } from 'zustand';

export type SyncPhase =
  /** Finding the account's copy. */
  | 'connecting'
  | 'syncing'
  | 'saved'
  /** It couldn't be reached just now. Tried again later. */
  | 'waiting'
  /** The account's space is used up. */
  | 'full'
  /** No private storage here: the library lives on this device alone. */
  | 'off';

interface SyncState {
  phase: SyncPhase;
  /** Changes here that aren't in the account yet. */
  pending: number;
  savedAt: number;
  /** The library may be shown: what is in the account is here, or it is taking too long. */
  opened: boolean;
}

export const useSync = create<SyncState>()(() => ({ phase: 'connecting', pending: 0, savedAt: 0, opened: false }));
