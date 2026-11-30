// Google settings are authoritative once a file exists. Env is bootstrap only.
import fs from "node:fs";
import path from "node:path";
import { envSuffix } from "./company-ids";
import { encryptFields, decryptFields } from "@/lib/crypto/data-encryption";
import { withFileLock } from "@/lib/file-lock";
import { writeFileAtomicSync } from "@/lib/fs-atomic";
import { isFromSettings, markFromSettings } from "./env-origin";

export type GoogleSettings = {
  developerToken?: string; clientId?: string; clientSecret?: string; refreshToken?: string;
  customerIdMBC?: string; customerIdMBI?: string; loginCustomerId?: string;
  customerIds?: Record<string, string>;
};
const secrets = ["developerToken", "clientSecret", "refreshToken"] as const;
const fields = {
  developerToken: "GOOGLE_ADS_DEVELOPER_TOKEN", clientId: "GOOGLE_ADS_CLIENT_ID",
  clientSecret: "GOOGLE_ADS_CLIENT_SECRET", refreshToken: "GOOGLE_ADS_REFRESH_TOKEN",
  customerIdMBC: "GOOGLE_ADS_CUSTOMER_ID_MBC", customerIdMBI: "GOOGLE_ADS_CUSTOMER_ID_MBI",
  loginCustomerId: "GOOGLE_ADS_LOGIN_CUSTOMER_ID",
} as const;

export function readGoogleCredentials(file: string): GoogleSettings {
  let raw: string;
  // Runtime credential storage (including caller-supplied paths), never a build
  // asset. Ignore tracing only; decoding, errors and filesystem behavior stay intact.
  try { raw = fs.readFileSync(/* turbopackIgnore: true */ file, "utf8"); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return {}; throw new Error("Google credential storage/configuration unavailable"); }
  try { return decodeGoogleCredentials(JSON.parse(raw)); }
  catch { throw new Error("Google credential storage/configuration unavailable"); }
}

export function decodeGoogleCredentials(parsed: unknown): GoogleSettings {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid settings");
  const saved = decryptFields(parsed as Record<string, unknown>, secrets);
  // Keep both historical spellings readable without a file migration.
  saved.customerIdMBC ??= saved.customerIdMbc;
  saved.customerIdMBI ??= saved.customerIdMbi;
  for (const field of Object.keys(fields)) {
    if (saved[field] !== undefined && typeof saved[field] !== "string") throw new Error("Invalid settings field");
  }
  if (saved.customerIds !== undefined && (!saved.customerIds || typeof saved.customerIds !== "object" || Array.isArray(saved.customerIds)
    || Object.values(saved.customerIds).some((v) => typeof v !== "string"))) throw new Error("Invalid company settings");
  for (const field of ["customerIdMBC", "customerIdMBI", "loginCustomerId"]) {
    if (saved[field] && !/^\d{10}$/.test(saved[field] as string)) throw new Error("Invalid Google account ID");
  }
  if (Object.entries((saved.customerIds ?? {}) as Record<string, string>).some(([co, v]) => !/^[A-Z][A-Z0-9_]{1,15}$/.test(co) || (v !== "" && !/^\d{10}$/.test(v)))) throw new Error("Invalid Google company ID");
  return saved;
}

export function googleEntries(saved: GoogleSettings, suffixOf: (co: string) => string) {
  const result: { field: string; name: string; value: string | undefined }[] = Object.entries(fields).map(([field, name]) => ({ field, name, value: saved[field as keyof typeof fields]?.trim() }));
  // Match startup: legacy fields win over customerIds when both are nonempty.
  for (const [co, value] of Object.entries(saved.customerIds ?? {})) {
    const name = `GOOGLE_ADS_CUSTOMER_ID_${suffixOf(co)}`;
    const legacy = result.find((e) => e.name === name);
    if (legacy?.value) continue;
    if (legacy) legacy.value = value.trim();
    else result.push({ field: `customerIds.${co}`, name, value: value.trim() });
  }
  return result;
}

/** No saved file: bootstrap env. Existing file: complete authority, including absent fields.
 * Legacy aliases/plaintext strings remain readable; next admin save encrypts secrets.
 */
export function effectiveGoogleEnv(file = path.resolve(process.cwd(), "data/google-settings.json"), suffixOf: (co: string) => string = envSuffix): Record<string, string | undefined> {
  const saved = readGoogleCredentials(file);
  if (!fs.existsSync(/* turbopackIgnore: true */ file)) return { ...process.env };
  return Object.fromEntries(googleEntries(saved, suffixOf).map(({ name, value }) => [name, value || undefined]));
}

export function applyGoogleSaved(raw: unknown, env: Record<string, string | undefined>, suffixOf: (co: string) => string): string[] {
  // Clear stale bootstrap even on invalid data, then report a generic error.
  const clear = () => { for (const name of Object.keys(env)) if ((Object.values(fields) as string[]).includes(name) || name.startsWith("GOOGLE_ADS_CUSTOMER_ID_")) delete env[name]; };
  let saved: GoogleSettings;
  try { saved = decodeGoogleCredentials(raw); } catch { clear(); throw new Error("Google credential storage/configuration unavailable"); }
  clear();
  const changed: string[] = [];
  for (const { name, value } of googleEntries(saved, suffixOf)) if (value) {
    env[name] = value; changed.push(name);
    if (env === process.env) markFromSettings(name);
  }
  return changed;
}

export function googleCredentialProvenance(file: string, suffixOf: (co: string) => string) {
  let saved: GoogleSettings = {};
  let storage: "readable" | "missing" | "unreadable" = "readable";
  try { saved = readGoogleCredentials(file); if (!fs.existsSync(/* turbopackIgnore: true */ file)) storage = "missing"; }
  catch { storage = "unreadable"; }
  const details = googleEntries(saved, suffixOf).map(({ field, name, value }) => {
    const runtime = storage === "unreadable" ? undefined : storage === "missing" ? process.env[name] : value;
    const origin = runtime ? (storage === "readable" || isFromSettings(name) ? "settings" : "env") : "unset";
    const persisted = typeof value === "string" && !!value;
    return { field, origin, persisted, matchesSaved: persisted ? runtime === value : null,
      restartConflict: false };
  });
  return {
    policy: "admin-first" as const, originBasis: "effective-config" as const, restartVerified: false, storage, fields: details,
    persisted: storage === "readable" && details.some((f) => f.persisted),
    effective: storage === "readable" && details.some((f) => f.persisted) && details.filter((f) => f.persisted).every((f) => f.matchesSaved),
    restartConflict: details.some((f) => f.restartConflict),
    // A prediction under the same env/key/path, not evidence of a runtime restart.
    restart: storage === "unreadable" ? "unknown" : details.some((f) => f.restartConflict) ? "env-conflict" : "same-key-storage-required",
    auth: "not-tested" as const,
  };
}
export type GoogleCredentialProvenance = ReturnType<typeof googleCredentialProvenance>;

export async function saveGoogleCredentials(file: string, patch: GoogleSettings, suffixOf: (co: string) => string) {
  return withFileLock(file, async () => {
    const existing = readGoogleCredentials(file); // Fail closed; never replace unreadable secrets.
    // One-time bootstrap snapshot on first admin save only. Existing legacy files
    // are already authoritative; never refill their omitted fields from stale env.
    if (!fs.existsSync(/* turbopackIgnore: true */ file)) {
      for (const [field, name] of Object.entries(fields)) {
        if (process.env[name]?.trim()) existing[field as keyof typeof fields] = process.env[name]!.trim();
      }
      existing.customerIds = {};
      for (const [name, value] of Object.entries(process.env)) {
        if (name.startsWith("GOOGLE_ADS_CUSTOMER_ID_") && value) existing.customerIds[name.slice("GOOGLE_ADS_CUSTOMER_ID_".length)] = value.trim();
      }
    }
    const merged = { ...existing, ...patch,
      ...(patch.customerIds ? { customerIds: { ...existing.customerIds, ...patch.customerIds } } : {}) };
    for (const [co, value] of Object.entries(patch.customerIds ?? {})) {
      const suffix = suffixOf(co);
      if (suffix === "MBC") merged.customerIdMBC = value;
      if (suffix === "MBI") merged.customerIdMBI = value;
    }
    decodeGoogleCredentials(merged); // Validate before disk or runtime mutation.
    writeFileAtomicSync(file, JSON.stringify(encryptFields(merged, secrets), null, 2));
    // No runtime mutation until encryption and atomic replacement both succeed.
    applyGoogleSaved(merged, process.env, suffixOf);
    return googleCredentialProvenance(file, suffixOf);
  });
}
