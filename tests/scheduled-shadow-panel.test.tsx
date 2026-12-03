import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { settings as en } from "@/lib/i18n/messages/en/settings";
import { settings as vietnamese } from "@/lib/i18n/messages/vi/settings";

const locale = vi.hoisted(() => ({ current: "en" }));
vi.mock("@/lib/i18n/client", () => ({
  useT: () => (key: string) => (locale.current === "vi" ? vietnamese : en)[key as keyof typeof en] ?? key,
}));
import ScheduledShadowPanel from "@/components/settings/ScheduledShadowPanel";

afterEach(() => { vi.unstubAllGlobals(); locale.current = "en"; });

describe("scheduled read-only shadow panel", () => {
  it.each(["en", "vi"])("renders translated click-only controls with initialization and saving gated (%s)", language => {
    locale.current = language;
    const fetch = vi.fn(() => { throw new Error("No network allowed"); });
    vi.stubGlobal("fetch", fetch);
    const html = renderToStaticMarkup(<ScheduledShadowPanel />);
    const messages = language === "vi" ? vietnamese : en;
    expect(fetch).not.toHaveBeenCalled();
    expect(html).toContain(messages["settings.shadow.title"]);
    expect(html).not.toContain("settings.shadow.");
    const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
    expect(buttons).toHaveLength(3);
    expect(buttons[0][1]).not.toContain('disabled=""');
    expect(buttons[0][2]).toContain(messages["settings.shadow.inspect"]);
    expect(buttons[1][1]).toContain('disabled=""');
    expect(buttons[1][2]).toContain(messages["settings.shadow.initialize"]);
    expect(buttons[2][1]).toContain('disabled=""');
    expect(buttons[2][2]).toContain(messages["settings.shadow.save"]);
    expect(html).toMatch(/type="checkbox"(?![^>]*checked)/);
    expect(html).toMatch(/<textarea[^>]*disabled=""/);
    expect(html).toContain('&quot;enabled&quot;: false');
    expect(html).toContain('&quot;killed&quot;: true');
    expect(html).toContain('&quot;targets&quot;: []');
    expect(html).toContain('&quot;startsAtMs&quot;: null');
    expect(html).toContain('readOnly="" value=""');
    expect(html).toContain('executionAllowed: false');
    expect(html).toContain('job.enabled');
    expect(html).toContain('config.enabled');
    expect(html).toContain('config.killed');
    expect(html).not.toContain('<script');
  });

  it("provides both locales for every scheduled-shadow message", () => {
    const keys = Object.keys(en).filter(key => key.startsWith("settings.shadow."));
    expect(keys.length).toBeGreaterThan(30);
    for (const key of keys) {
      expect(vietnamese).toHaveProperty(key);
      expect(en[key as keyof typeof en]).toBeTruthy();
      expect(vietnamese[key as keyof typeof vietnamese]).toBeTruthy();
    }
  });
});
