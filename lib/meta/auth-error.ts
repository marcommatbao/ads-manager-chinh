/** Only documented error envelopes are inspected; never messages or request config. */
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}

export function classifyMetaAuthError(value: unknown) {
  const root = record(value)
  const candidates = [record(record(record(root.response).data).error), record(root.error), root]
  for (const error of candidates) {
    const code = error.code
    if (code !== 190 && code !== "190" && code !== 102 && code !== "102" && code !== 104 && code !== "104") continue
    const invalidated = (code === 190 || code === "190") && (error.error_subcode === 460 || error.error_subcode === "460")
    return {
      code: invalidated ? "session_invalidated" as const : "auth_error" as const,
      action: "reconnect_required" as const,
      actionHint: invalidated
        ? "Meta session was invalidated. An administrator must reconnect or replace the credential through secure settings."
        : "Meta authorization failed. An administrator must review or reconnect the credential through secure settings.",
      retryAfterSeconds: null,
    }
  }
  return null
}
