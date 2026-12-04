import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { settings } from "@/lib/i18n/messages/en/settings";

// Run the component's handlers with persistent hook slots; no DOM or network dependency.
const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0 }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(), useState: (initial: unknown) => {
  const index = hooks.cursor++;
  if (!(index in hooks.values)) hooks.values[index] = initial;
  return [hooks.values[index], (next: unknown) => { hooks.values[index] = typeof next === "function" ? next(hooks.values[index]) : next; }];
} }));
vi.mock("@/lib/i18n/client", () => ({ useT: () => (key: string, args: Record<string, unknown> = {}) => {
  let value: string = settings[key as keyof typeof settings] ?? key;
  for (const [name, replacement] of Object.entries(args)) value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
} }));
import Panel from "@/components/settings/BoundedPolicyPanel";
type Node = ReactElement<{ children?: unknown; onClick?: () => Promise<void>; onChange?: (event: unknown) => void; disabled?: boolean; value?: string; type?: string }>;
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Node;
  return [node, ...nodes(node.props.children)];
}
function render() { hooks.cursor = 0; return nodes(Panel()); }
function button(label: string) { return render().find(node => node.props.onClick && (Array.isArray(node.props.children) ? node.props.children.join("") : node.props.children) === label)!; }
function input(value: string) { return render().find(node => node.type === "input" && node.props.value === value)!; }
const record = { policyId: "draft", revision: 1, lifecycle: "draft", policy: { revision: "1", mode: "shadow" } };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { hooks.values = []; hooks.cursor = 0; fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());
async function load() {
  // Locate by dictionary to avoid assuming the inspect label.
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ records: [record] }) });
  await button(settings["settings.bounded.inspect"]).props.onClick?.();
  await button("draft · 1 · draft · shadow").props.onClick?.();
}
it("requires explicit bound confirmation; changing revision clears it", async () => {
  await load();
  expect(button("Close draft").props.disabled).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const checkbox = () => render().filter(node => node.type === "input" && node.props.type === "checkbox")[1];
  checkbox().props.onChange?.({ target: { checked: true } });
  expect(button("Close draft").props.disabled).toBe(false);
  input("1").props.onChange?.({ target: { value: "2" } });
  expect(button("Close draft").props.disabled).toBe(true);
  input("2").props.onChange?.({ target: { value: "1" } });
  expect(button("Close draft").props.disabled).toBe(true);
  checkbox().props.onChange?.({ target: { checked: true } });
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ records: [record] }) });
  await button(settings["settings.bounded.inspect"]).props.onClick?.();
  expect(button("Close draft").props.disabled).toBe(true);
  checkbox().props.onChange?.({ target: { checked: true } });
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ record: { ...record, revision: 2, lifecycle: "revoked" } }) });
  await button("Close draft").props.onClick?.();
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ operation: "archive", policyId: "draft", expectedRevision: 1 });
  expect(button(settings["settings.bounded.save"]).props.disabled).toBe(true);
  expect(button(settings["settings.bounded.evaluate"]).props.disabled).toBe(true);
  expect(button(settings["settings.bounded.loadHistory"]).props.disabled).toBe(false);
  input("draft").props.onChange?.({ target: { value: "new-draft" } });
  expect(input("0")).toBeDefined();
  expect(button(settings["settings.bounded.save"]).props.disabled).toBe(false);
  expect(button("Close draft").props.disabled).toBe(true);
});
it("save updates the list and visible status; next revision preparation is explicit", async () => {
  await load();
  const textarea = () => render().find(node => node.type === "textarea")!;
  expect(JSON.parse(textarea().props.value!).revision).toBe("1");
  await button(settings["settings.bounded.prepareRevision"]).props.onClick?.();
  expect(JSON.parse(textarea().props.value!).revision).toBe("2");
  expect(input("1")).toBeDefined();
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ record: { ...record, revision: 2, policy: { ...record.policy, revision: "2" } } }) });
  await button(settings["settings.bounded.save"]).props.onClick?.();
  expect(button("draft · 2 · draft · shadow")).toBeDefined();
  expect(render().some(node => node.props.children === "Saved draft draft, revision 2.")).toBe(true);
  expect(JSON.parse(textarea().props.value!).revision).toBe("2");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
