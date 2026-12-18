// Checks a player's Firebase sign-in token. Names and photos come from Google via this token,
// never from the app, so nobody can pretend to be someone else.

import { createRemoteJWKSet, jwtVerify } from "jose";

export interface Identity {
  uid: string;
  name: string;
  photo: string | null;
}

export interface AuthEnv {
  FIREBASE_PROJECT_ID: string;
  /** "1" only in .dev.vars on the developer's computer: accepts "dev:<name>" test tokens. */
  DEV_AUTH?: string;
}

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

export function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f<>]/g, "").trim() : "";
  // Players are shown by first name at the table.
  return (name.split(/\s+/)[0] || "Player").slice(0, 20);
}

/** Only Google's own photo host is allowed, so a photo can't be used to track players. */
export function cleanPhoto(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "lh3.googleusercontent.com" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function verifyToken(token: string, env: AuthEnv): Promise<Identity> {
  if (env.DEV_AUTH === "1" && token.startsWith("dev:")) {
    const name = cleanName(token.slice(4));
    return { uid: `dev-${name.toLowerCase()}`, name, photo: null };
  }
  const project = env.FIREBASE_PROJECT_ID;
  const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
    algorithms: ["RS256"],
    issuer: `https://securetoken.google.com/${project}`,
    audience: project,
  });
  const provider = (payload.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  if (!payload.sub || provider !== "google.com") throw new Error("Only Google sign-in is accepted");
  return { uid: payload.sub, name: cleanName(payload.name), photo: cleanPhoto(payload.picture) };
}
