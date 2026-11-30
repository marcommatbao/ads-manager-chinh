import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { maskSecret, isMaskedPlaceholder } from "@/lib/settings/validators/credentials";
import { writeAuditEntry } from "@/lib/settings/audit";
import { guardViewCredentials, guardEditCredentials } from "@/lib/settings/guards";
import { encryptFields, decryptFields } from "@/lib/crypto/data-encryption";
import { withFileLock } from "@/lib/file-lock";
import fs from "fs";
import { writeFileAtomicSync } from "@/lib/fs-atomic";
import path from "path";
import { cleanCompanyMap, envSuffix } from "@/lib/settings/company-ids";
import { companyIds, companyLabel } from "@/lib/companies";
import { isFromSettings, markFromSettings, setByInfra } from "@/lib/settings/env-origin";

const SETTINGS_PATH = path.resolve(process.cwd(), "data/meta-settings.json");

type MetaSettings = {
  accessToken?: string;
  adAccountId?: string;
  appId?: string;
  appSecret?: string;
  /** Đợt 21 A4: pixel / trang Meta theo công ty của bản cài → NEXT_PUBLIC_META_PIXEL_ID_<hậu tố>… (đọc lúc chạy ở máy chủ). */
  companies?: Record<string, { pixelId?: string; pageId?: string }>;
};

// Real secrets only — appId/adAccountId are identifiers, not credentials.
const ENCRYPTED_FIELDS = ["accessToken", "appSecret"] as const;

function readSettings(): MetaSettings {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8")) as MetaSettings;
      return decryptFields(raw, ENCRYPTED_FIELDS);
    }
  } catch { /* ignore */ }
  return {};
}

/** Đợt 21 A4 (soát bảo mật): đọc để GHI — lỗi đọc / giải mã thì NÉM, không trả {} (trả {} rồi ghi = xoá sạch khoá đã lưu khác). */
function readSettingsForWrite(): ReturnType<typeof readSettings> {
  if (!fs.existsSync(SETTINGS_PATH)) return {};
  const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid Meta settings");
  const decoded = decryptFields(raw, ENCRYPTED_FIELDS) as MetaSettings;
  for (const field of ["accessToken", "appSecret", "appId", "adAccountId"] as const) {
    if (decoded[field] !== undefined && typeof decoded[field] !== "string") throw new Error("Invalid Meta field");
  }
  return decoded;
}

// Keep the original infra value server-side even after this process applies an admin save.
let infraAccessToken: string | undefined;
function tokenMetadata(savedToken?: string) {
  const infra = infraAccessToken ?? (setByInfra("META_ACCESS_TOKEN") ? process.env.META_ACCESS_TOKEN : undefined);
  const current = process.env.META_ACCESS_TOKEN || savedToken;
  return {
    configured: !!current,
    source: process.env.META_ACCESS_TOKEN ? (isFromSettings("META_ACCESS_TOKEN") ? "settings" : "environment") : savedToken ? "settings" : "none",
    restartConflict: !!infra && !!savedToken && infra !== savedToken,
    authentication: "not_verified",
  };
}

async function saveSettings(settings: MetaSettings) {
  return withFileLock(SETTINGS_PATH, async () => {
    const existing = readSettingsForWrite();
    const merged = { ...existing, ...settings };
    // A failed read, encryption or atomic rename must leave runtime untouched.
    const toWrite = encryptFields(merged, ENCRYPTED_FIELDS);
    writeFileAtomicSync(SETTINGS_PATH, JSON.stringify(toWrite, null, 2));
    if (setByInfra("META_ACCESS_TOKEN")) infraAccessToken ??= process.env.META_ACCESS_TOKEN;
    for (const [field, name] of [["accessToken", "META_ACCESS_TOKEN"], ["adAccountId", "META_AD_ACCOUNT_ID"], ["appId", "META_APP_ID"], ["appSecret", "META_APP_SECRET"]] as const) {
      if (settings[field]) {
        process.env[name] = settings[field];
        markFromSettings(name);
      }
    }
    for (const [co, v] of Object.entries(merged.companies ?? {})) {
      for (const [k, prefix] of [["pixelId", "NEXT_PUBLIC_META_PIXEL_ID"], ["pageId", "NEXT_PUBLIC_META_PAGE_ID"]] as const) {
        const name = `${prefix}_${envSuffix(co)}`, val = v[k];
        if (val) { process.env[name] = val; markFromSettings(name); } else if (settings.companies?.[co] && k in settings.companies[co]) delete process.env[name]; // xoá trắng = bỏ ngay
      }
    }
    return { persisted: true, ...tokenMetadata(merged.accessToken) };
  });
}

// GET — masked values; never expose raw secrets
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const credGuard = guardViewCredentials(user);
  if (credGuard) return credGuard;

  const saved = readSettings();
  const rawAccessToken = process.env.META_ACCESS_TOKEN || saved.accessToken || "";
  const rawAccountId   = process.env.META_AD_ACCOUNT_ID || saved.adAccountId || "";
  const rawAppId       = process.env.META_APP_ID || saved.appId || "";
  const rawAppSecret   = process.env.META_APP_SECRET || saved.appSecret || "";
  const fmtAccountId   = rawAccountId ? (rawAccountId.startsWith("act_") ? rawAccountId : `act_${rawAccountId}`) : "";

  return NextResponse.json({
    ok: true,
    adAccountId: fmtAccountId,            // not a secret — return as-is
    accessToken: maskSecret(rawAccessToken),
    appId:       maskSecret(rawAppId),
    appSecret:   maskSecret(rawAppSecret),
    // Đợt 21 A4: pixel / trang theo công ty (mã công khai, không phải bí mật)
    companies: companyIds().map((co) => ({ id: co, label: companyLabel(co),
      pixelId: process.env[`NEXT_PUBLIC_META_PIXEL_ID_${envSuffix(co)}`] || saved.companies?.[co]?.pixelId || "",
      pageId: process.env[`NEXT_PUBLIC_META_PAGE_ID_${envSuffix(co)}`] || saved.companies?.[co]?.pageId || "" })),
    ...tokenMetadata(saved.accessToken),
    connected: {
      accessToken: !!rawAccessToken,
      adAccountId: !!rawAccountId,
    },
  });
}

// POST — skip fields that are masked placeholders (client echoed them back unchanged)
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const editGuard = guardEditCredentials(user);
  if (editGuard) return editGuard;

  const body = await request.json() as { accessToken?: string; adAccountId?: string; appId?: string; appSecret?: string; companies?: Record<string, { pixelId?: string; pageId?: string }> };

  const settings: MetaSettings = {};
  if (body.companies !== undefined) {
    const px = cleanCompanyMap(Object.fromEntries(Object.entries(body.companies ?? {}).map(([k, v]) => [k, v?.pixelId ?? ""])), [10, 20]);
    const pg = cleanCompanyMap(Object.fromEntries(Object.entries(body.companies ?? {}).map(([k, v]) => [k, v?.pageId ?? ""])), [5, 20]);
    const errs = [...px.errors, ...pg.errors];
    if (errs.length) return NextResponse.json({ ok: false, error: errs.join(" · ") }, { status: 400 });
    const cur = readSettings().companies ?? {};
    settings.companies = { ...cur };
    for (const co of new Set([...Object.keys(px.map), ...Object.keys(pg.map)])) settings.companies[co] = { ...cur[co], ...(co in px.map ? { pixelId: px.map[co] } : {}), ...(co in pg.map ? { pageId: pg.map[co] } : {}) };
  }
  if (body.accessToken !== undefined) {
    if (typeof body.accessToken !== "string" || !body.accessToken.trim()) {
      return NextResponse.json({ ok: false, error: "Access token phải là chuỗi không rỗng." }, { status: 400 });
    }
    const token = body.accessToken.trim();
    if (!isMaskedPlaceholder(token)) {
      if (/\s/.test(token)) return NextResponse.json({ ok: false, error: "Access token không được chứa khoảng trắng." }, { status: 400 });
      settings.accessToken = token;
    }
  }
  if (body.adAccountId)                                           settings.adAccountId  = body.adAccountId.replace(/^act_/, "");
  if (body.appId      && !isMaskedPlaceholder(body.appId))       settings.appId        = body.appId;
  if (body.appSecret  && !isMaskedPlaceholder(body.appSecret))   settings.appSecret    = body.appSecret;

  if (Object.keys(settings).length === 0) {
    return NextResponse.json({ ok: true, message: "Không có thay đổi mới nào để lưu.", persisted: false });
  }

  let result: Awaited<ReturnType<typeof saveSettings>>;
  try { result = await saveSettings(settings); }
  catch { return NextResponse.json({ ok: false, error: "Không lưu được cấu hình Meta (lỗi đọc, mã hoá hoặc ghi đĩa). Cấu hình đang chạy được giữ nguyên. Liên hệ quản trị." }, { status: 500 }); }

  // Log field names only — never values (SECRET domain)
  await writeAuditEntry(
    "credentials_meta", user, "update",
    Object.keys(settings).join(", "),
    null, null, "ALL",
  );

  return NextResponse.json({ ok: true, message: "Meta credentials đã lưu.", ...result });
}
