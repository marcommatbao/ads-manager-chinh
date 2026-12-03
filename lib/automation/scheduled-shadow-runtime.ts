import { resolve } from "node:path";
import { getCurrentUser } from "@/lib/auth";
import { canAccessCompany } from "@/lib/permissions";
import { isCompany } from "@/lib/companies/registry";
import { getJobControl } from "@/lib/jobs/store";
import { GOOGLE_CUSTOMER_IDS } from "@/lib/google-ads-client";
import { readGoogleCampaignState } from "@/lib/campaigns/mutations";
import { createScheduledShadow } from "./scheduled-shadow";

export function scheduledShadowRuntime() {
  return createScheduledShadow({
    filePath: resolve("data/scheduled-shadow.json"), draftPath: resolve("data/bounded-policy-drafts.json"),
    readCampaign: async (company, campaign, expectedAccount) => {
      // Server account mapping must match BEFORE any provider call as well as in returned state.
      if (!isCompany(company) || GOOGLE_CUSTOMER_IDS[company]?.replace(/-/g, "") !== expectedAccount) throw new Error("SHADOW_ACCOUNT_MAPPING_DENIED");
      return readGoogleCampaignState(company, campaign);
    },
    jobEnabled: () => getJobControl("scheduled_shadow").enabled,
    // Used only by the Admin config API, never invoked by the cron read-only context.
    authorizeAdmin: async (companies, subject) => {
      const u = await getCurrentUser();
      if (!u) throw new Error("UNAUTHORIZED");
      if (u.role !== "super_admin" || u.id.startsWith("seo_") || u.mustChangePassword || (subject && u.id !== subject) ||
          !companies.every(c => isCompany(c) && canAccessCompany(u, c))) throw new Error("FORBIDDEN");
      return u.id;
    },
  });
}
