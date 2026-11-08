import { describe, it, expect } from "vitest";
import { isUserResponse } from "./user-account";
const profile = {
  id: "00000000-0000-4000-8000-000000000001",
  nickname: "名字",
  avatarDataUrl: null,
  preferences: { audience: "all", scenes: [] },
  status: "active",
  revision: 1,
  createdAt: "2026-09-17T02:00:00Z",
  lastLoginAt: "2026-09-17T02:00:00Z",
  deletionRequestedAt: null,
};
const response = {
  profile,
  audienceOptions: ["all", "women", "men"].map((audience) => ({
    audience,
    enabled: audience !== "men",
    message: "",
  })),
};
describe("Mobile account response validation", () => {
  it("accepts a complete private profile and explicit audience coverage", () =>
    expect(isUserResponse("UserProfileResponse", response)).toBe(true));
  it.each([
    { ...profile, preferences: { audience: "unknown", scenes: [] } },
    { ...profile, revision: 0 },
    { ...profile, avatarDataUrl: "https://untrusted.invalid/avatar.svg" },
    { ...profile, status: "admin" },
  ])("rejects an invalid profile without accepting arbitrary avatar links or privileges", (p) =>
    expect(isUserResponse("UserProfileResponse", { ...response, profile: p })).toBe(false),
  );
  it("rejects duplicated or incomplete availability entries", () =>
    expect(
      isUserResponse("UserProfileResponse", {
        ...response,
        audienceOptions: [
          response.audienceOptions[0],
          response.audienceOptions[0],
          response.audienceOptions[2],
        ],
      }),
    ).toBe(false));
});
