import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLibraryLeaveGuard } from "./use-library-leave-guard";

afterEach(() => vi.restoreAllMocks());
function Editor({
  dirty,
  busy = false,
  navigate,
}: {
  dirty: boolean;
  busy?: boolean;
  navigate: () => void;
}) {
  useLibraryLeaveGuard(dirty, busy);
  return (
    <a
      href="/admin/calendar"
      onClick={(event) => {
        event.preventDefault();
        navigate();
      }}
    >
      前往日历
    </a>
  );
}

it("retains an unsaved editor when route navigation is declined, and protects browser unload", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const navigate = vi.fn();
  render(<Editor dirty navigate={navigate} />);
  fireEvent.click(screen.getByRole("link"));
  expect(confirm).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
});

it("allows saved editors and opening a new tab, but does not leave while a save is running", () => {
  const confirm = vi.spyOn(window, "confirm");
  const navigate = vi.fn();
  const { rerender } = render(<Editor dirty={false} navigate={navigate} />);
  fireEvent.click(screen.getByRole("link"));
  expect(navigate).toHaveBeenCalledTimes(1);
  rerender(<Editor dirty navigate={navigate} />);
  fireEvent.click(screen.getByRole("link"), { metaKey: true });
  expect(navigate).toHaveBeenCalledTimes(2);
  rerender(<Editor dirty busy navigate={navigate} />);
  fireEvent.click(screen.getByRole("link"));
  expect(navigate).toHaveBeenCalledTimes(2);
  expect(confirm).not.toHaveBeenCalled();
});
