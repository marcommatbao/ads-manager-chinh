// ============================================================
// Lightweight cron guard for use in existing route handlers.
//
// Usage (no refactor of existing logic needed):
//
//   const guard = await startJobRun("nba_engine", "cron");
//   if (guard.blocked) return guard.response!;
//   try {
//     const result = { ... };
//     await guard.finish("success", summarize(result));
//     return NextResponse.json(result);
//   } catch (err) {
//     await guard.finish("failure", null, err);
//     throw err; // or return 500
//   }
// ============================================================

import { lastScheduledAt, cronMatches } from "./tick";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { isSourceJob, claimSourceJob, finishSourceJob } from "./source-lease";
import { getJobControl, appendJobRun, updateJobRun } from "./store";
import { getJobDescriptor } from "./registry";
import type { JobId, JobRunStatus } from "./types";
import { envSatisfied } from "@/lib/connect/env-satisfied";

// In-process overlap guard (shared across all route invocations)
import { RUNNING_JOBS as RUNNING } from "./execution-state";

export interface JobRunHandle {
  blocked: false;
  runId: string;
  startMs: number;
  finish(status: "success" | "failure", summary?: string | null, err?: unknown): Promise<void>;
}

export interface JobBlocked {
  blocked: true;
  response: NextResponse;
}

export async function startJobRun(
  jobId: JobId,
  triggeredBy = "cron",
): Promise<JobRunHandle | JobBlocked> {
  // Đợt 24b: lượt chạy bù do nhịp tick gửi (header x-cron-catchup) → ghi rõ trong lịch sử trang Jobs.
  let catchupRequested = false;
  let catchupDue: string | null = null;
  if (triggeredBy === "cron" || isSourceJob(jobId)) {
    try {
      const { headers } = await import("next/headers")
      catchupDue = (await headers()).get("x-cron-catchup");
      catchupRequested = catchupDue !== null;
      if (catchupRequested && triggeredBy === "cron") triggeredBy = "cron · chạy bù"
    } catch { /* ngoài ngữ cảnh request (test) — giữ "cron" */ }
  }
  // 1. Pause check
  const control = getJobControl(jobId);
  if (!control.enabled) {
    return {
      blocked: true,
      response: NextResponse.json({
        paused: true, jobId,
        reason:    control.pauseReason ?? "Job is paused",
        pausedBy:  control.pausedBy,
        pausedAt:  control.pausedAt,
      }, { status: 423 }),
    };
  }

  // 2. Preflight — required env vars (except CRON_SECRET which is already checked)
  const desc       = getJobDescriptor(jobId);
  const missingEnv = desc.requiredEnv.filter(k => k !== "CRON_SECRET" && !envSatisfied(k));
  if (missingEnv.length > 0) {
    const runId = crypto.randomUUID();
    const now   = new Date().toISOString();
    if (!isSourceJob(jobId)) await appendJobRun({
      runId, jobId, status: "preflight_failed",
      startedAt: now, finishedAt: now, durationMs: 0,
      resultSummary: null, errorSummary: `Missing env: ${missingEnv.join(", ")}`,
      triggeredBy,
    });
    return {
      blocked: true,
      response: NextResponse.json({
        success: false, jobId,
        error: `Preflight failed — missing env: ${missingEnv.join(", ")}`,
      }, { status: 503 }),
    };
  }

  let sourceToken: string | null = null;
  if (isSourceJob(jobId)) {
    try {
      const now = new Date();
      const due = catchupRequested ? new Date(catchupDue ?? "invalid") : desc.cronExpr
        ? lastScheduledAt(desc.cronExpr, now, new Date(now.getTime() - 8 * 86400000)) : null;
      if (!due || !desc.cronExpr || !Number.isFinite(due.getTime()) || due.getTime() > now.getTime() ||
          due.getTime() % 60000 !== 0 || !cronMatches(desc.cronExpr, due) ||
          (catchupRequested && (now.getTime() - due.getTime() > 6 * 3600000 || catchupDue !== due.toISOString()))) {
        return { blocked: true, response: NextResponse.json({ error: "SOURCE_OCCURRENCE_INVALID" }, { status: 400 }) };
      }
      sourceToken = claimSourceJob(jobId, due.getTime());
      if (!sourceToken) return { blocked: true, response: NextResponse.json({ success: false, jobId, error: "SOURCE_LEASE_BLOCKED" }, { status: 409 }) };
    } catch {
      return { blocked: true, response: NextResponse.json({ success: false, jobId, error: "SOURCE_LEASE_STORE_UNAVAILABLE" }, { status: 503 }) };
    }
  }
  // 3. Overlap guard
  if (!isSourceJob(jobId) && RUNNING.has(jobId)) {
    const runId = crypto.randomUUID();
    const now   = new Date().toISOString();
    await appendJobRun({
      runId, jobId, status: "skipped",
      startedAt: now, finishedAt: now, durationMs: 0,
      resultSummary: "Skipped — previous run still in progress", errorSummary: null,
      triggeredBy,
    });
    return {
      blocked: true,
      response: NextResponse.json({
        success: false, jobId, skipped: true,
        reason: "Previous run still in progress",
      }, { status: 409 }),
    };
  }

  // 4. Record start
  const runId   = crypto.randomUUID();
  const startMs = Date.now();
  const startIso = new Date(startMs).toISOString();
  RUNNING.add(jobId);

  try { await appendJobRun({
    runId, jobId, status: "running",
    startedAt: startIso, finishedAt: null, durationMs: null,
    resultSummary: null, errorSummary: null, triggeredBy,
  }); } catch (err) {
    if (!isSourceJob(jobId)) throw err;
    RUNNING.delete(jobId);
    // Retain the durable claim on history failure: no handler ran, but no unsafe release.
    throw new Error("JOB_HISTORY_UNAVAILABLE");
  }

  return {
    blocked: false,
    runId,
    startMs,
    async finish(status: JobRunStatus, summary?: string | null, err?: unknown) {
      if (isSourceJob(jobId) && sourceToken) finishSourceJob(jobId, sourceToken, status as "success" | "failure");
      RUNNING.delete(jobId);
      const finishMs = Date.now();
      await updateJobRun(jobId, runId, {
        status,
        finishedAt:    new Date(finishMs).toISOString(),
        durationMs:    finishMs - startMs,
        resultSummary: isSourceJob(jobId) ? `Source handler ${status}` : summary ?? null,
        errorSummary: isSourceJob(jobId) ? (status === "failure" ? "SOURCE_HANDLER_FAILED" : null) : err instanceof Error
          ? err.message.slice(0, 200)
          : typeof err === "string" ? err.slice(0, 200) : null,
      });
    },
  };
}
