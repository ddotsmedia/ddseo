import { decryptSecret, encryptSecret } from "@ddseo/shared";
import type { GoogleTokens } from "./google.js";

/** Tokens are stored as AES-256-GCM(JSON), bound to their connector row via AAD so a blob cannot be moved to another connector. */
export const sealTokens = (t: GoogleTokens, key: Buffer, connectorId: string): Buffer =>
  encryptSecret(JSON.stringify(t), key, `connector:${connectorId}`);

export const openTokens = (blob: Buffer, key: Buffer, connectorId: string): GoogleTokens =>
  JSON.parse(decryptSecret(blob, key, `connector:${connectorId}`)) as GoogleTokens;
