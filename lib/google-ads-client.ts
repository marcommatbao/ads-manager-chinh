import { guardGoogleBudgetCustomer } from "@/lib/google/budget-writer-boundary";
import { effectiveGoogleEnv } from "@/lib/settings/google-credentials";
import { GoogleAdsApi, Customer } from "google-ads-api"
import { companyDef, companyIds } from "@/lib/companies/registry"
import { gatewayEnabled, getGatewayToken } from "@/lib/connect/gateway"
import { gatewayCustomerIdFor, loginCustomerIdFor, readConnect } from "@/lib/connect/store"
import { GatewayCustomer } from "@/lib/google/gateway-customer"

// Đợt 21 A4: tạo client LÚC DÙNG và tạo lại khi khoá đổi (dán ở Cài đặt → API Keys có hiệu lực ngay, không cần khởi động lại).
// Trước đây client được tạo một lần lúc import → developer token / client secret mới chỉ áp dụng sau khi khởi động lại.
let cached: { key: string; api: GoogleAdsApi } | null = null
export function googleAdsApi(): GoogleAdsApi { return getClient() }

// 12/10/2026: Google bỏ developer token từ 09/09/2026 — "optional and ignored by the API servers"; quyền truy cập
// tính theo Google Cloud project của OAuth client (developers.google.com/google-ads/api/docs/first-call/dev-token).
// ĐO THẬT 12/10: KHÔNG gửi header → 200; gửi header RỖNG → 400 "developer-token parameter is missing".
// ⇒ thiếu token phải truyền `undefined` (thư viện bỏ header), TUYỆT ĐỐI không truyền "". Mọi chỗ dùng hàm này.
export function googleDevToken(): string | undefined {
  return (effectiveGoogleEnv().GOOGLE_ADS_DEVELOPER_TOKEN ?? "").trim() || undefined
}

function getClient(): GoogleAdsApi {
  const id = effectiveGoogleEnv().GOOGLE_ADS_CLIENT_ID ?? "", secret = effectiveGoogleEnv().GOOGLE_ADS_CLIENT_SECRET ?? "", dev = googleDevToken()
  const key = `${id}\u0000${secret}\u0000${dev ?? ""}`
  // Kiểu của thư viện khai developer_token: string nhưng thư viện chạy đúng với undefined (bỏ header) — xem googleDevToken.
  if (!cached || cached.key !== key) cached = { key, api: new GoogleAdsApi({ client_id: id, client_secret: secret, developer_token: dev as string }) }
  return cached.api
}

// Map company → Customer ID. Đợt 21a: theo danh sách công ty của bản cài (GOOGLE_ADS_CUSTOMER_ID_<hậu tố>), đọc LÚC TRA
// (không chụp lúc import) để khoá dán ở Cài đặt (21e) có hiệu lực ngay. Bản Mắt Bão: { MBC, MBI } như cũ.
const customerIdOf = (company: string): string => {
  // Chế độ cổng: tài khoản khách đã chọn ở Cài đặt → Kết nối Google Ads (data/connect.json), không qua biến môi trường.
  if (gatewayEnabled()) return gatewayCustomerIdFor(company) as string
  const suf = companyDef(company)?.envSuffix ?? company
  return effectiveGoogleEnv(undefined, co => companyDef(co)?.envSuffix ?? co)[`GOOGLE_ADS_CUSTOMER_ID_${suf}`] as string
}
export const GOOGLE_CUSTOMER_IDS: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_t, k) => (typeof k === "string" && companyIds().includes(k) ? customerIdOf(k) : undefined),
  has: (_t, k) => typeof k === "string" && companyIds().includes(k),
  ownKeys: () => companyIds(),
  getOwnPropertyDescriptor: (_t, k) => (typeof k === "string" && companyIds().includes(k) ? { enumerable: true, configurable: true, value: customerIdOf(k) } : undefined),
})

// Chế độ cổng (MB_CONNECT_*): một GatewayCustomer cho mỗi (kết nối, mã tài khoản) — token xin từ cổng, không có secret.
const gatewayCustomers = new Map<string, Customer>()
export function gatewayGoogleCustomer(customerId: string, loginCustomerId?: string): Customer {
  const conn = readConnect().google
  const id = customerId.replace(/-/g, "")
  const key = `${conn?.connectionId ?? "none"}:${id}:${loginCustomerId ?? ""}`
  let c = gatewayCustomers.get(key)
  if (!c) {
    c = guardGoogleBudgetCustomer(new GatewayCustomer({ customerId: id, loginCustomerId, cacheKey: conn?.connectionId ?? "none" }, () => getGatewayToken("google")), id)
    gatewayCustomers.set(key, c)
  }
  return c
}

// Khởi tạo customer client
export function getGoogleAdsCustomer(company: string, expectedAccountId?: string): Customer {
  const mapped = GOOGLE_CUSTOMER_IDS[company]
  // Exact-money reads bind the normalized customer ID before client creation.
  // Existing callers retain their mapping behavior; caller input alone grants no scope.
  if (expectedAccountId !== undefined && (!/^[1-9][0-9]{0,19}$/.test(expectedAccountId) || typeof mapped !== "string" || mapped.replace(/-/g, "") !== expectedAccountId)) throw new Error("GOOGLE_ACCOUNT_MAPPING_MISMATCH")
  const customerId = expectedAccountId ?? mapped
  if (gatewayEnabled()) {
    const id = customerId
    return gatewayGoogleCustomer(id, id ? loginCustomerIdFor(id) : undefined)
  }
  return guardGoogleBudgetCustomer(getClient().Customer({
    customer_id:      customerId,
    refresh_token:    effectiveGoogleEnv().GOOGLE_ADS_REFRESH_TOKEN!,
    login_customer_id: effectiveGoogleEnv().GOOGLE_ADS_LOGIN_CUSTOMER_ID,
  }), customerId)
}

// Helper: Format Customer ID (loại bỏ dấu gạch)
export function formatCustomerId(id: string): string {
  return id.replace(/-/g, "")
}

/** @deprecated dùng getGoogleAdsCustomer — giữ để không vỡ chỗ import mặc định (nếu có). */
export default new Proxy({} as GoogleAdsApi, { get: (_t, k) => (getClient() as unknown as Record<string | symbol, unknown>)[k] })
