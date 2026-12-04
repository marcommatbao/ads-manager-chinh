import type { Customer } from "google-ads-api";

/** Trusted server predicate only. Throw on missing/corrupt enrolled authority.
 * This is NOT approval: enrolled SDK amount writes always deny, including undo.
 */
export type BudgetEnrollment = (normalizedAccountId: string) => boolean;

// Prerequisite deliberately unsatisfied: canonical coordinator has no durable
// account enrollment/lost-ledger marker yet. No env/request/config opt-in.
const runtimeEnrollment: BudgetEnrollment = () => false;
const object = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === "object" ? x as Record<string, unknown> : {};
const normalize = (x: string) => typeof x === "string" ? x.replace(/-/g, "") : "";
const key = (x: string) => x.replace(/_/g, "").toLowerCase();
function amountUpdate(value: unknown): boolean {
  const x = object(value);
  if (Object.keys(x).some(k => key(k) === "amountmicros")) return true;
  // Masks can clear a field even without a value. Wildcard/empty mask is
  // conservative; service update without a mask derives it from the resource.
  return Object.entries(x).some(([k, v]) => {
    if (key(k) !== "updatemask") return false;
    const paths = typeof v === "string" ? v.split(",") : object(v).paths;
    return !Array.isArray(paths) || paths.length === 0 || paths.some(p =>
      typeof p !== "string" || p.trim() === "" || p === "*" || p.split(".").some(s => key(s) === "amountmicros"));
  });
}
function protectedResources(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(protectedResources);
  const x = object(value);
  const out: unknown[] = [];
  if (key(String(x.entity)) === "campaignbudget" && x.operation === "update") {
    if (amountUpdate(x.resource) || amountUpdate(x)) out.push(x.resource);
  }
  for (const [k, v] of Object.entries(x)) {
    if (key(k) === "campaignbudgetoperation") {
      const op = object(v);
      if ("update" in op && (amountUpdate(op.update) || amountUpdate(op))) out.push(op.update);
    } else if (k !== "resource") out.push(...protectedResources(v));
  }
  return out;
}

/** No request-facing bypass. Default runtime remains disabled pending durable
 * enrollment. Predicate injection is for trusted server composition/offline tests;
 * production factories expose no predicate argument. No store opened on reads.
 */
export function guardGoogleBudgetCustomer<T extends Customer>(customer: T, accountId: string,
  enrollment: BudgetEnrollment = runtimeEnrollment): T {
  const account = normalize(accountId);
  function check(resources: unknown[]) {
    if (!resources.length) return;
    const accounts = new Set([account]);
    for (const resource of resources) {
      const x = object(resource);
      const name = x.resource_name ?? x.resourceName;
      const match = typeof name === "string" && /^customers\/([0-9-]+)\/campaignBudgets\/[0-9]+$/.exec(name);
      if (match) accounts.add(normalize(match[1]));
    }
    // Check both bound and resource account: a mismatched resource cannot evade
    // enrollment by being submitted through an unenrolled customer.
    for (const id of accounts) {
      if (enrollment(id)) throw new Error("GOOGLE_BUDGET_COMMON_WRITER_DENIED");
    }
  }
  return new Proxy(customer, {
    get(target, property) {
      const value = Reflect.get(target as object, property, target);
      if (property === "campaignBudgets") return new Proxy(value, {
        get(service, method) {
          const fn = Reflect.get(service, method, service);
          if (method === "update") return async (...args: unknown[]) => {
            const resources = Array.isArray(args[0]) ? args[0] : [args[0]];
            check(resources.filter(amountUpdate));
            return Reflect.apply(fn, service, args);
          };
          return typeof fn === "function" ? fn.bind(service) : fn;
        },
      });
      if (property === "mutateResources") return async (...args: unknown[]) => {
        check(protectedResources(args[0]));
        return Reflect.apply(value, target, args);
      };
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
