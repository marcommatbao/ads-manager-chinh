export interface DiscoveryInput { company: string; campaignId: string; targetId: string; from: string; to: string; seeds: string[] }
export type Quality = 'complete' | 'partial' | 'unavailable';
export interface Source { quality: Quality; readAt: string; reasons: string[] }
export interface InventoryKeyword { text: string; match: string; status: string; targetId: string; negative: boolean }
export interface Observed { text: string; clicks: number | null; conversions: number | null; cost: number | null }
export interface Historical { text: string; avgMonthlySearches: number | null; competition: string | null; bidLow: number | null; bidHigh: number | null; closeVariants: string[] }
export interface Candidate {
  id: string; text: string; match: 'EXACT'; sources: ('user_seed' | 'existing_keyword' | 'observed_query' | 'planner_idea')[];
  state: 'already_present' | 'paused_present' | 'negative_conflict' | 'review_required' | 'observed_opportunity' | 'exploration';
  observed: Omit<Observed, 'text'> | null; historical: Omit<Historical, 'text'> | null; reasons: string[];
}
export interface DiscoveryContext { company: string; customerId: string; campaignId: string; campaignName: string; campaignStatus: string; targetId: string; targetName: string; targetStatus: string; currency: string | null; timezone: string | null; locations: string[]; excludedLocations: string[]; languages: string[]; network: 'GOOGLE_SEARCH' | 'GOOGLE_SEARCH_AND_PARTNERS' | null }
export interface DiscoverySnapshot { input: DiscoveryInput; context: DiscoveryContext; readAt: string; partial: boolean; sources: Record<'inventory' | 'observed' | 'negatives' | 'targeting' | 'planner', Source>; candidates: Candidate[]; limitations: string[]; capabilities: { readOnly: true; apply: false }; seedCounts: {
  /** Total planned seeds after deduplication and inventory expansion (legacy name). */
  requested: number;
  /** Seeds submitted in a successful Planner response; zero when blocked or failed. */
  processed: number;
  /** Deduplicated user seeds and inventory additions; absent in legacy snapshots. */
  userProvided?: number; autoAdded?: number;
} }

/** Public view: internal connection digest and actor never leave the server. */
export interface DiscoverySession {
  id: string; revision: number; createdAt: string; savedAt: string;
  archived?: boolean; archivedAt?: string; executionEligible?: boolean; archiveDue?: boolean;
  selectedIds: string[]; snapshot: DiscoverySnapshot; stale: boolean; expiresAt: string;
}
export interface DiscoveryHistoryItem {
  id: string; revision: number; campaignId: string; targetId: string;
  archived?: boolean; archiveDue?: boolean;
  createdAt: string; readAt: string; from: string; to: string; stale: boolean;
}
