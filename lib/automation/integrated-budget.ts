import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cookies } from "next/headers";
import { resolveSession, type SessionMemberRecord } from "../auth";
import { authorizeHuman } from "./human-approval";
import { collectHumanBudget } from "./google-budget-evidence";
import { enrollmentPaths, runtimeBudgetEnrollment } from "./budget-enrollment";
import { ExecutionCoordinator } from "./execution-coordinator";
import { executeBoundedBudget, type SingleAttemptBudgetAdapter } from "./bounded-execution";
import { prepareGoogleBudgetTransport } from "./google-budget-transport";

if (typeof window !== "undefined") throw new Error("SERVER_ONLY_BUDGET_COMPOSITION");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
// These are missing independently verified runtime evidence sources, not switches.
// Local REST implementation exists; network/proxy retry behavior and writers
// outside these factories are NOT qualified by its presence or by a human claim.
const runtimeGaps = ["canonical_mount_shared_across_all_writers_unqualified", "runtime_rest_proxy_single_attempt_unqualified", "outside_writer_exclusion_unqualified", "exact_business_canary_scope_not_supplied"] as const;

/** No route/job installs a dispatch capability. Production inspects actual local
 * prerequisites but cannot mint a capability from caller booleans/env/strings.
 * A future runtime verifier installs a private issuer here after qualifying the
 * evidence sources; the execution pipeline below does not need replacement. */
export async function openIntegratedBudgetComposition() {
  return openComposition(prepareGoogleBudgetTransport, false);
}

async function openComposition(prepare: typeof prepareGoogleBudgetTransport | ((r: {company:string;accountId:string;campaignId:string}) => Promise<SingleAttemptBudgetAdapter>), fixture: boolean) {
  const token = (await cookies()).get("adscommand_session")?.value;
  const proofHash = createHash("sha256").update(token ?? "").digest("hex");
  const freshHuman = (company: string) => {
    const members: SessionMemberRecord[] = JSON.parse(readFileSync(resolve("data/team-members.json"),"utf8"));
    return authorizeHuman(token ? resolveSession(token,id => members.find(m=>m.id===id)??null) : null,company);
  };
  function verify(c: ExecutionCoordinator, id: string, expectedHash: string) {
    const stored = c.humanIntent(id), actor = freshHuman(stored.request.company);
    if (!runtimeBudgetEnrollment(stored.request.accountId)) throw new Error("EXACT_ENROLLMENT_REQUIRED");
    return c.verifyHumanDispatch(id,expectedHash,actor.id,proofHash,enrollmentPaths().database);
  }
  function readiness(id: string, expectedHash: string) {
      const blockers: string[] = [];
      let c: ExecutionCoordinator | undefined;
      try { c = new ExecutionCoordinator(); verify(c,id,expectedHash); }
      catch (e) { blockers.push(e instanceof Error && /^[A-Z_]+$/.test(e.message) ? e.message : "LOCAL_COMPOSITION_UNAVAILABLE"); }
      finally { c?.close(); }
      if (!fixture) blockers.push(...runtimeGaps);
      return { status: blockers.length ? "integration_blocked" : "fixture_ready", executionAllowed:false as const, blockers };
  }
  return Object.freeze({
    readiness,
    async dispatch(id: string, expectedHash: string, timeoutMs: number) {
      const ready = readiness(id,expectedHash);
      if (ready.blockers.length) return ready;
      const c = new ExecutionCoordinator();
      try {
        const inode = lstatSync(enrollmentPaths().database);
        const r = verify(c,id,expectedHash);
        // Credential acquisition finishes before any reservation/admission.
        const transport = await prepare(r);
        let fingerprintVerified = false;
        const adapter: SingleAttemptBudgetAdapter = {
          transportContract:transport.transportContract,
          async read(request,signal) {
            if (fingerprintVerified) return transport.read(request,signal);
            const evidence = await collectHumanBudget(request);
            signal.throwIfAborted();
            const b = evidence.budget;
            const fingerprint = hash([b.company,b.provider,b.accountId,b.campaignId,b.budgetResource,b.currency,b.moneyScale,b.budgetMinor,b.explicitlyShared,b.linkedCampaignIds,evidence.provenance]);
            if (fingerprint !== request.sourceHash || Date.parse(evidence.expiresAt)<=Date.now()) throw new Error("SOURCE_CHANGED");
            fingerprintVerified = true;
            return b;
          },
          submit:(request,signal)=>transport.submit(request,signal),
        };
        // Fresh member/session, canonical mount, enrollment and hash checks after
        // provider I/O and again immediately before durable admission. No await
        // occurs between this final proof, admission and transport invocation.
        return await executeBoundedBudget(c,r,adapter,timeoutMs,()=>{
          const current = lstatSync(enrollmentPaths().database);
          if (current.dev !== inode.dev || current.ino !== inode.ino) throw new Error("CANONICAL_COORDINATOR_REPLACED");
          verify(c,id,expectedHash);
        });
      } finally { c.close(); }
    },
  });
}

/** Existing NODE_ENV test guard; no production caller chooses origin/auth or a
 * fake qualification bit. This seam only installs the loopback fixture adapter. */
export async function testOnlyIntegratedBudgetComposition(prepare: (r: {company:string;accountId:string;campaignId:string}) => Promise<SingleAttemptBudgetAdapter>) {
  if (process.env.NODE_ENV !== "test") throw new Error("TEST_COMPOSITION_DENIED");
  return openComposition(prepare,true);
}
