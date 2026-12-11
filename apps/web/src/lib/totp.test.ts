import { describe, it, expect } from "vitest";
import { qrDataUrl, secretFromUri } from "./totp";

const URI = "otpauth://totp/DDSEO:admin%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=DDSEO&period=30&digits=6";
describe("2FA enrolment helpers", () => {
  it("shown setup key equals the secret in the totpURI", () => {
    expect(secretFromUri(URI)).toBe("JBSWY3DPEHPK3PXP");
    expect(secretFromUri("not a uri")).toBe("");
  });
  it("QR is a local PNG data URL generated from the URI (differs per URI)", async () => {
    const a = await qrDataUrl(URI); const b = await qrDataUrl(URI.replace("JBSWY3DP", "KBSWY3DP"));
    expect(a).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]{200,}$/);
    expect(a).not.toBe(b);
  });
});
