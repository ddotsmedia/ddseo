import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

type Keys = { emptyNext: { printPdf?: string }; overview: { addFirstProject?: string } };
const E = en as unknown as Keys;
const A = ar as unknown as Keys;

describe("i18n keys used by Theme C screens", () => {
  it("emptyNext.printPdf exists in en and ar", () => {
    expect(E.emptyNext.printPdf).toBeTruthy();
    expect(A.emptyNext.printPdf).toBeTruthy();
  });
  it("overview.addFirstProject exists in en and ar", () => {
    expect(E.overview.addFirstProject).toBe("Add your first project");
    expect(A.overview.addFirstProject).toBeTruthy();
  });
});
