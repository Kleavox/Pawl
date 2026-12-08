import { describe, expect, it } from "vitest";

import { PAGE_PATHS, PAGES } from "./pages";
import { PATHS, pathOf, placeOf } from "./routes";

describe("routes", () => {
  it("has a prerendered page for every path and no other, named after its path", () => {
    expect([...PAGE_PATHS].sort()).toEqual([...PATHS].sort());
    expect(PAGES["index.html"]).toBe("/");
    expect(PAGES["key/profile.html"]).toBe("/key/profile");
    expect(PAGES["link-oauth.html"]).toBe("/link-oauth");
    expect(Object.keys(PAGES)).toHaveLength(PATHS.length);
  });

  it("round-trips every path through its view", () => {
    for (const path of PATHS) {
      const place = placeOf(path);
      expect(place, path).not.toBeNull();
      expect(pathOf(place!.view), path).toBe(path);
    }
  });

  it("puts the key's sections at B with their numbers", () => {
    expect(placeOf("/key/profile")).toEqual({
      view: "profile",
      framing: "B",
      section: 1,
    });
    expect(placeOf("/key/devices")).toEqual({
      view: "devices",
      framing: "B",
      section: 2,
    });
    expect(placeOf("/key/apps")?.section).toBe(3);
    expect(placeOf("/key/security")?.section).toBe(4);
    expect(placeOf("/key/registry")?.section).toBe(5);
  });

  it("puts the sign-in and its result pages at A", () => {
    expect(placeOf("/")).toEqual({
      view: "methods",
      framing: "A",
      section: null,
    });
    expect(placeOf("/verify")?.framing).toBe("A");
  });

  it("knows no other path", () => {
    expect(placeOf("/key/nowhere")).toBeNull();
    expect(placeOf("/key")).toBeNull();
  });

  it("files a view's steps under their section's path", () => {
    expect(pathOf("delete")).toBe("/key/security");
    expect(pathOf("registry-secret")).toBe("/key/registry");
    expect(pathOf("code")).toBe("/");
  });
});
