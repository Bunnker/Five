import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { publicCalendarFixture } from "../test-fixtures/public-calendar";
import { PublicDateStrip, DateCalendar } from "./public-date-navigation";
import { parseCalendarSummary } from "../lib/public-calendar-summary";
afterEach(() => vi.unstubAllGlobals());
const headers = { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" };
describe("public date navigation metadata", () => {
  it("keeps a historical selected date visible while the server civil date is today", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    render(<PublicDateStrip date="2026-09-23" element="水" civilDate="2026-09-24" />);
    expect(screen.getByRole("link", { name: "查看2026-09-23穿搭" })).toHaveAttribute(
      "aria-current",
      "date",
    );
  });
  it("renders the server summary before the browser refresh finishes", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const initialSummary = publicCalendarFixture("2026-09-16", "2026-09-22");
    render(
      <PublicDateStrip
        date="2026-09-16"
        element="火"
        civilDate="2026-09-16"
        initialSummary={initialSummary}
      />,
    );
    expect(screen.getByRole("link", { name: "查看2026-09-17穿搭" })).toHaveTextContent("火");
    expect(screen.getByRole("link", { name: "查看2026-09-19穿搭" })).toHaveTextContent("金");
    expect(screen.queryByRole("link", { name: "查看2026-09-15穿搭" })).not.toBeInTheDocument();
  });
  it("shows server day elements and relative date labels without changing the selected date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(publicCalendarFixture("2026-09-16", "2026-09-22")), {
          headers,
        }),
      ),
    );
    render(<PublicDateStrip date="2026-09-16" element="火" civilDate="2026-09-16" />);
    await screen.findByText("明天");
    const next = screen.getByRole("link", { name: "查看2026-09-17穿搭" });
    await waitFor(() => expect(next).toHaveTextContent("火"));
    expect(next).toHaveTextContent("明天");
    expect(next).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "查看2026-09-19穿搭" })).toHaveTextContent("金");
    expect(screen.getByRole("link", { name: "查看2026-09-16穿搭" })).toHaveTextContent("今天");
    expect(screen.queryByRole("link", { name: "查看2026-09-15穿搭" })).not.toBeInTheDocument();
  });
  it("ignores an old month's slower response", async () => {
    const requests: Array<{ url: string; resolve: (r: Response) => void }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => new Promise<Response>((resolve) => requests.push({ url, resolve }))),
    );
    render(<DateCalendar date="2026-09-16" element="火" />);
    fireEvent.click(screen.getByRole("button", { name: "下个月" }));
    expect(requests).toHaveLength(2);
    const reply = async (index: number, element: "water" | "wood") => {
      const request = requests[index]!;
      const url = new URL(request.url, "http://five.test");
      await act(async () =>
        request.resolve(
          new Response(
            JSON.stringify(
              publicCalendarFixture(
                url.searchParams.get("startDate")!,
                url.searchParams.get("endDate")!,
                element,
              ),
            ),
            { headers },
          ),
        ),
      );
    };
    await reply(1, "water");
    await reply(0, "wood");
    expect(screen.getByRole("link", { name: "查看2026-10-15穿搭" })).toHaveTextContent("水");
    expect(screen.getByRole("heading", { name: "2026年10月" })).toBeVisible();
  });
  it("does not invent other day elements when the summary is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 503 })));
    render(<PublicDateStrip date="2026-09-16" element="火" />);
    expect(
      within(screen.getByRole("link", { name: "查看2026-09-17穿搭" })).getByText("—"),
    ).toBeVisible();
    expect(screen.queryByText("查看", { exact: true })).not.toBeInTheDocument();
  });
  it("rejects missing, repeated, or inconsistent metadata instead of mixing days", () => {
    const good = publicCalendarFixture();
    expect(parseCalendarSummary(good, good.startDate, good.endDate)).not.toBeNull();
    const bad = structuredClone(good);
    bad.days[1] = bad.days[0]!;
    expect(parseCalendarSummary(bad, good.startDate, good.endDate)).toBeNull();
    const mismatch = structuredClone(good);
    mismatch.days[0]!.dayElementLabel = "火";
    expect(parseCalendarSummary(mismatch, good.startDate, good.endDate)).toBeNull();
  });
});
