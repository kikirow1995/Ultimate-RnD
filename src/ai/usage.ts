// STUB — to be replaced by the AI-engine agent (A1). Keep the export names and signatures.
import type { UsageRecord } from '@/types';

/** Persist one request's usage (called by callClaude). Also triggers budget alerts. */
export async function recordUsage(rec: Omit<UsageRecord, 'id'>): Promise<void> {
  void rec;
}

/** Live usage records since a timestamp (for charts). */
export function useUsageRecords(sinceTs: number): UsageRecord[] | undefined {
  void sinceTs;
  return [];
}

/** Spend in the current calendar month (USD). */
export function useMonthSpend(): number | undefined {
  return 0;
}

export async function monthToDateSpend(): Promise<number> {
  return 0;
}
