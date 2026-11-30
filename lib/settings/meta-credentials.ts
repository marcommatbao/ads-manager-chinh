import { decryptFields } from "@/lib/crypto/data-encryption";
import { isMaskedPlaceholder } from "./validators/credentials";

/** Validate the whole credential snapshot before applying any token/account field.
 * Missing fields retain infrastructure fallback. Invalid/decryption failures leave
 * the entire runtime credential group untouched, never mixing in a partial file.
 * Legacy plaintext strings remain supported by decryptFields.
 */
export function decodeMetaCredentials(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid Meta settings");
  const decoded = decryptFields(raw as Record<string, unknown>, ["accessToken", "appSecret"]);
  const result: Record<string, string> = {};
  for (const field of ["accessToken", "adAccountId", "appId", "appSecret"] as const) {
    const value = decoded[field];
    if (value === undefined) continue;
    if (typeof value !== "string") throw new Error("Invalid Meta credential");
    const trimmed = value.trim();
    if (!trimmed || /\s/.test(trimmed) || isMaskedPlaceholder(trimmed) || trimmed === "[object Object]") {
      throw new Error("Invalid Meta credential");
    }
    if (field === "adAccountId" && !/^(act_)?\d+$/.test(trimmed)) throw new Error("Invalid Meta account");
    if (field === "appId" && !/^\d+$/.test(trimmed)) throw new Error("Invalid Meta app");
    result[field] = trimmed;
  }
  return result;
}
