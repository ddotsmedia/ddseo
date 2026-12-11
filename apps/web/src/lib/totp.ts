import QRCode from "qrcode";

/** Base32 secret from a Better Auth totpURI (otpauth://totp/...?secret=...). Empty string if absent. */
export const secretFromUri = (uri: string): string => { try { return new URL(uri).searchParams.get("secret") ?? ""; } catch { return ""; } };
/** QR as a PNG data URL, generated in the browser (no external QR service). */
export const qrDataUrl = (uri: string): Promise<string> => QRCode.toDataURL(uri, { width: 224, margin: 2, errorCorrectionLevel: "M" });
