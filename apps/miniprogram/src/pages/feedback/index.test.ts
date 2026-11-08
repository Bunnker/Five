import { afterEach, describe, expect, it, vi } from "vitest";
type Screen = { data: { body: string; saving: boolean }; back: () => void };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../config");
});
async function harness() {
  let page!: Screen;
  let reply: (r: { confirm: boolean }) => void = () => {};
  const navigateBack = vi.fn(),
    disableAlertBeforeUnload = vi.fn(),
    showModal = vi.fn((v: { success: typeof reply }) => {
      reply = v.success;
    });
  vi.doMock("../../config", () => ({ apiOrigin: "https://api.test" }));
  vi.stubGlobal("wx", { navigateBack, disableAlertBeforeUnload, showModal });
  vi.stubGlobal("Page", (p: Screen) => {
    page = p;
  });
  await import("./index");
  return { page, navigateBack, showModal, confirm: (confirm: boolean) => reply({ confirm }) };
}
describe("Feedback leave protection", () => {
  it("keeps typed feedback when cancelling the leave prompt", async () => {
    const h = await harness();
    h.page.data.body = "尚未提交的建议";
    h.page.back();
    expect(h.showModal).toHaveBeenCalledOnce();
    h.confirm(false);
    expect(h.navigateBack).not.toHaveBeenCalled();
    expect(h.page.data.body).toBe("尚未提交的建议");
    h.confirm(true);
    expect(h.navigateBack).toHaveBeenCalledOnce();
  });
  it("does not navigate while a submit is pending", async () => {
    const h = await harness();
    h.page.data.saving = true;
    h.page.back();
    expect(h.navigateBack).not.toHaveBeenCalled();
    expect(h.showModal).not.toHaveBeenCalled();
  });
});
