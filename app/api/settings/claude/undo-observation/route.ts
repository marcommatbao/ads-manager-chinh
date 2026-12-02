import { ProposalError } from "@/lib/mcp/proposals"
import { z } from "zod"
import { ObservationError, requireObservationAdmin, undoObservation } from "@/lib/mcp/undo-observation-service"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const schema = z.object({ proposalId: id, expectedRevision: z.number().int().min(0).max(2147483646) }).strict()
const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "Cache-Control": "no-store" } })
async function handle(fn: () => Promise<unknown>) {
  try { await requireObservationAdmin(); return json(await fn()) }
  catch (e) { if (e instanceof ProposalError && e.message === "Reconciliation revision conflict") return json({ error: "REVISION_CONFLICT" }, 409); return e instanceof ObservationError ? json({ error: e.code }, e.status) : json({ error: "OBSERVATION_UNAVAILABLE" }, 503) }
}
export async function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams
    if (params.size !== 1 || !id.safeParse(params.get("proposalId")).success) throw new ObservationError("INVALID", 400)
    return undoObservation(params.get("proposalId")!)
  })
}
export async function POST(request: Request) {
  return handle(async () => {
    let same = false
    try {
      const raw = request.headers.get("origin") ?? "", origin = new URL(raw)
      same = ["http:", "https:"].includes(origin.protocol) && !origin.username && !origin.password && origin.origin === raw && origin.host === (request.headers.get("host") ?? new URL(request.url).host)
    } catch {}
    if (!same || ![null, "same-origin"].includes(request.headers.get("sec-fetch-site")) || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new ObservationError("CSRF_DENIED", 403)
    const reader = request.body?.getReader()
    if (!reader) throw new ObservationError("INVALID", 400)
    const chunks: Uint8Array[] = []; let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        size += value.length
        if (size > 1024) { await reader.cancel(); throw new ObservationError("INVALID", 400) }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    let body: unknown
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { throw new ObservationError("INVALID", 400) }
    const parsed = schema.safeParse(body)
    if (!parsed.success) throw new ObservationError("INVALID", 400)
    return undoObservation(parsed.data.proposalId, parsed.data.expectedRevision)
  })
}
