import { it, expect, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
vi.mock("@/lib/i18n/client", () => ({ useT: () => (key: string) => key }))
import { UndoObservationPanel } from "@/components/settings/undo-observation-panel"
it("renders an exact-id labelled empty form with observation disabled and status", () => {
  const html = renderToStaticMarkup(<UndoObservationPanel />)
  expect(html).toContain('for="undo-proposal"')
  expect(html).toContain('id="undo-proposal"')
  expect(html).toContain('role="status"')
  expect(html).toContain('settings.undo.empty')
  expect(html.match(/\sdisabled=""/g)).toHaveLength(2)
  expect(html).not.toContain("verified execution")
})
