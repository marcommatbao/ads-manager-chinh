import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { GOOGLE_CUSTOMER_IDS, getGoogleAdsCustomer } from "../google-ads-client";
import { isCompany } from "../companies/registry";
import type { CollectedBudget } from "./bounded-execution";

if (typeof window !== "undefined") throw new Error("SERVER_ONLY_BUDGET_COLLECTOR");

export type BudgetEvidence = { budget: CollectedBudget; provenance: string; observedAt: string; expiresAt: string };
export type BudgetTarget = { company: string; accountId: string; campaignId: string };
const fail = (code: string): never => { throw new Error(code); };
const canonicalId = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,19}$/.test(v);

/** Preserve Google INTEGER micros. SDK query may already have converted Long to
 * number: unsafe numbers are unrecoverable and rejected, never rounded back.
 * Long's signed 32-bit words are decoded directly, without toNumber/toString. */
export function exactGoogleInteger(raw: unknown): number {
  let value: bigint;
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw)) return fail("GOOGLE_INTEGER_INVALID");
    value = BigInt(raw);
  } else if (typeof raw === "string" && /^(0|[1-9][0-9]{0,19})$/.test(raw)) {
    value = BigInt(raw);
  } else if (raw && typeof raw === "object" && "__isLong__" in raw && raw.__isLong__ === true && "low" in raw && "high" in raw && "unsigned" in raw) {
    const { low, high, unsigned } = raw;
    if (typeof low !== "number" || typeof high !== "number" || typeof unsigned !== "boolean" || !Number.isInteger(low) || !Number.isInteger(high) || low < -2147483648 || low > 2147483647 || high < -2147483648 || high > 2147483647) return fail("GOOGLE_INTEGER_INVALID");
    value = (BigInt(high >>> 0) << BigInt(32)) + BigInt(low >>> 0);
    if (!unsigned && high < 0) value -= BigInt(1) << BigInt(64);
  } else return fail("GOOGLE_INTEGER_INVALID");
  if (value < BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) return fail("GOOGLE_INTEGER_OVERFLOW");
  return Number(value);
}

type Row = { customer?: { id?: unknown; currency_code?: unknown }; campaign?: { resource_name?: unknown }; campaign_budget?: { resource_name?: unknown; amount_micros?: unknown; explicitly_shared?: unknown; reference_count?: unknown; period?: unknown } };

/** Read-only, three bounded SELECTs at most; no application retry. Five seconds
 * TOTAL monotonic time (including mapping/client creation); late results cannot
 * advance to another read or mint evidence. SDK transport may finish in background.
 * Three SELECTs are not an atomic provider snapshot. Freshness is the budget
 * SELECT read time, not analytical data quality. */
export async function collectHumanBudget(target: BudgetTarget): Promise<BudgetEvidence> {
  const deadline = performance.now() + 5000;
  const checkTime = () => { if (performance.now() >= deadline) fail("SOURCE_READ_TIMEOUT"); };
  const checkMapping = () => {
    checkTime();
    const mapped = GOOGLE_CUSTOMER_IDS[target.company];
    if (!isCompany(target.company) || !canonicalId(target.accountId) || !canonicalId(target.campaignId) || typeof mapped !== "string" || !/^[0-9-]+$/.test(mapped) || mapped.replace(/-/g, "") !== target.accountId) fail("GOOGLE_ACCOUNT_MAPPING_MISMATCH");
    checkTime();
  };
  checkMapping(); // Before constructing a credential-bearing client or any network.
  const client = getGoogleAdsCustomer(target.company,target.accountId);
  const query = async (sql: string): Promise<Row[]> => {
    checkMapping();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const rows = await Promise.race([client.query(sql), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("SOURCE_READ_TIMEOUT")), Math.max(0, deadline-performance.now())); })]);
      checkMapping();
      if (!Array.isArray(rows) || rows.length > 2) return fail("GOOGLE_SOURCE_INVALID");
      return rows as Row[];
    } finally { clearTimeout(timer); }
  };
  const account = await query("SELECT customer.id, customer.currency_code FROM customer LIMIT 2");
  const currency = account[0]?.customer?.currency_code;
  if (account.length !== 1 || String(exactGoogleInteger(account[0]?.customer?.id)) !== target.accountId || typeof currency !== "string" || !Intl.supportedValuesOf("currency").includes(currency)) return fail("GOOGLE_ACCOUNT_INVALID");
  const rows = await query(`SELECT customer.id, campaign.resource_name, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.reference_count, campaign_budget.period FROM campaign WHERE campaign.id = ${target.campaignId} LIMIT 2`);
  const readAt = Date.now(); // Actual budget SELECT completion, before ownership read.
  const row = rows[0], campaign = `customers/${target.accountId}/campaigns/${target.campaignId}`, b = row?.campaign_budget;
  if (rows.length !== 1 || String(exactGoogleInteger(row?.customer?.id)) !== target.accountId || row?.campaign?.resource_name !== campaign || typeof b?.resource_name !== "string" || !new RegExp(`^customers/${target.accountId}/campaignBudgets/[1-9][0-9]{0,19}$`).test(b.resource_name) || (b.period !== 2 && b.period !== "DAILY") || b.explicitly_shared !== false || exactGoogleInteger(b.reference_count) !== 1) return fail("GOOGLE_OWNERSHIP_UNVERIFIED");
  const amount = exactGoogleInteger(b.amount_micros);
  if (amount <= 0) return fail("GOOGLE_MONEY_INVALID");
  // Two rows prove multiplicity; LIMIT 1 can never establish exclusive ownership.
  const linked = await query(`SELECT campaign.resource_name FROM campaign WHERE campaign.campaign_budget = '${b.resource_name}' LIMIT 2`);
  if (linked.length !== 1 || linked[0]?.campaign?.resource_name !== campaign) return fail("GOOGLE_OWNERSHIP_UNVERIFIED");
  checkMapping();
  const budget: CollectedBudget = { company:target.company, provider:"google", accountId:target.accountId, campaignId:target.campaignId, budgetResource:b.resource_name, currency, moneyScale:1_000_000, budgetMinor:amount, explicitlyShared:false, linkedCampaignIds:[target.campaignId] };
  // Canonical provider fields only: read timestamps must not break reapproval.
  const hash = createHash("sha256").update(JSON.stringify([target.company,target.accountId,currency,campaign,b.resource_name,String(amount),"DAILY",false,1,[campaign]])).digest("hex");
  return { budget, provenance:`google-budget-micros-v1:${hash}`, observedAt:new Date(readAt).toISOString(), expiresAt:new Date(readAt+30_000).toISOString() };
}
