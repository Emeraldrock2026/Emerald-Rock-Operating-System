import * as projectFiles from "./project-files";
import { describe, expect, it } from "vitest";
import { fileModuleAccess, fileStoragePath, parseTags, photoRejection, safeFileName } from "./project-files";

const base = { businessOn: true, projectOn: true, canView: true, canContribute: true, canManage: false };

describe("fileModuleAccess", () => {
  it("contributors upload when the module is on for business and project", () => {
    expect(fileModuleAccess(base)).toEqual({ visible: true, canUpload: true, historicOnly: false });
  });
  it("viewers see but cannot upload", () => {
    expect(fileModuleAccess({ ...base, canContribute: false }).canUpload).toBe(false);
  });
  it("switched off for the project hides it from members", () => {
    expect(fileModuleAccess({ ...base, projectOn: false }).visible).toBe(false);
  });
  it("switched off for the business leaves project admins read-only access", () => {
    expect(fileModuleAccess({ ...base, businessOn: false, canManage: true })).toEqual({ visible: true, canUpload: false, historicOnly: true });
  });
  it("no project access means nothing", () => {
    expect(fileModuleAccess({ ...base, canView: false, canManage: true }).visible).toBe(false);
  });
});

describe("paths and names", () => {
  it("builds the five-part storage path the database checks", () => {
    expect(fileStoragePath({ tenantId: "t", projectId: "p", module: "photos", fileId: "f", uploadId: "u", fileName: "Site photo 1.JPG" }))
      .toBe("t/p/photos/f/u-Site_photo_1.JPG");
  });
  it("strips slashes so a name cannot add path parts", () => {
    expect(safeFileName("../a/b.pdf")).not.toContain("/");
  });
  it("keeps the extension when shortening", () => {
    const n = safeFileName("x".repeat(200) + ".pdf");
    expect(n.length).toBe(120);
    expect(n.endsWith(".pdf")).toBe(true);
  });
});

describe("tags and validation", () => {
  it("parses tags uniquely in lower case", () => {
    expect(parseTags(" Roof, roof ,Level 2,, ")).toEqual(["roof", "level 2"]);
  });
  it("rejects non-images for photos and files over 50 MB", () => {
    expect(photoRejection({ type: "application/pdf", size: 10 }, "photos")).toBe("Not an image");
    expect(photoRejection({ type: "application/pdf", size: 10 }, "documents")).toBeNull();
    expect(photoRejection({ type: "image/jpeg", size: 51 * 1024 * 1024 }, "photos")).toBe("Larger than 50 MB");
  });
});

describe("Photos by day", () => {
  const photo = (id: string, ...at: string[]) => ({ id, versions: at.map((uploaded_at, i) => ({ version_no: i + 1, uploaded_at })) });
  const list = [photo("a", "2026-12-01T10:00:00Z"), photo("b", "2026-12-03T09:00:00Z"), photo("c", "2026-12-01T16:00:00Z", "2026-12-20T09:00:00Z"), photo("d", "2026-06-30T23:30:00Z")];
  it("groups photos by the day they were first added, newest first, and reverses on request", () => {
    const { photosByDay } = projectFiles;
    expect(photosByDay(list, "Europe/London").map((g) => [g.day, g.photos.map((p) => p.id)])).toEqual([["2026-12-03", ["b"]], ["2026-12-01", ["c", "a"]], ["2026-07-01", ["d"]]]);
    expect(photosByDay(list, "Europe/London", false).map((g) => [g.day, g.photos.map((p) => p.id)])).toEqual([["2026-07-01", ["d"]], ["2026-12-01", ["a", "c"]], ["2026-12-03", ["b"]]]);
  });
  it("keeps a photo with no stored version at the end under no date", () => {
    const { photosByDay } = projectFiles;
    expect(photosByDay([photo("x"), photo("a", "2026-12-01T10:00:00Z")], "Europe/London").map((g) => g.day)).toEqual(["2026-12-01", null]);
  });
});

describe("switched-off project features", () => {
  const off = { ...base, projectOn: false };
  it("are hidden from the project's menu, tabs, dashboard and shortcuts for everyone, project admins included", () => {
    expect(projectFiles.inProjectMenus(fileModuleAccess(base))).toBe(true);
    expect(projectFiles.inProjectMenus(fileModuleAccess(off))).toBe(false);
    expect(projectFiles.inProjectMenus(fileModuleAccess({ ...off, canManage: true }))).toBe(false);
    expect(projectFiles.inProjectMenus(fileModuleAccess({ ...base, businessOn: false, canManage: true }))).toBe(false);
  });
  it("stay available to a project admin for switching back on, and never allow new entries while off", () => {
    expect(fileModuleAccess({ ...off, canManage: true })).toEqual({ visible: true, canUpload: false, historicOnly: true });
  });
});
