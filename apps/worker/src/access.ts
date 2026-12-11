/**
 * Every request is the person's only once Cloudflare Access has signed them in (section 7.1,
 * ADR 0009). Access stands in front of the Worker and puts a token it signed on each request it
 * lets through; the Worker checks that token against the keys the Access team publishes, on every
 * request, and holds no OAuth code and no keys of its own.
 */

/** The Access application a Deployment sits behind: its team's domain and its audience tag. */
export type AccessApplication = { teamDomain: string; audience: string };

/** One key Access signs with, as its team domain publishes it. */
export type AccessKey = JsonWebKey & { kid: string };

/**
 * The keys an Access team signs its tokens with. One of the faked things (section 13):
 * the real one reads them from the team domain, and tests sign with a key of their own.
 */
export interface AccessKeySet {
  /** Every key the team publishes now. Throws KeySetUnreachable when they cannot be read. */
  keys(): Promise<AccessKey[]>;
}

/** The keys could not be read: the network failed, or the team domain did not answer with them. */
export class KeySetUnreachable extends Error {}

/** The header Access puts its token for the application in, on every request it lets through. */
export const ACCESS_TOKEN_HEADER = "cf-access-jwt-assertion";

/** The keys an Access team publishes at its domain. */
export function publishedKeySet(teamDomain: string): AccessKeySet {
  return {
    async keys() {
      let response: Response;
      try {
        response = await fetch(new URL("/cdn-cgi/access/certs", teamDomain));
      } catch (error) {
        throw new KeySetUnreachable(`The Access keys could not be fetched: ${error}`);
      }
      if (!response.ok) {
        throw new KeySetUnreachable(`The Access team domain answered ${response.status}.`);
      }
      let published: unknown;
      try {
        published = await response.json();
      } catch {
        throw new KeySetUnreachable("The Access team domain answered with no key set.");
      }
      const keys = (published as { keys?: unknown }).keys;
      if (!Array.isArray(keys)) {
        throw new KeySetUnreachable("The Access team domain answered with no key set.");
      }
      return keys.filter(
        (key): key is AccessKey => typeof key === "object" && typeof key?.kid === "string",
      );
    },
  };
}

/**
 * A token Access signed in that is not the person's: it carries another address, or none, or the
 * Deployment names no address of the person's to tell (unset). Signing in again as the same
 * Google account does not mend it; signing out of Access, to sign in as the person, does.
 */
export type NotThePersons = "other" | "none" | "unset";

/**
 * Signed in as the person: by a browser, or by a client through Access's managed OAuth, which
 * the token Access signed tells by its `oauth` claim.
 */
export type SignedIn = "signed_in" | "signed_in_through_oauth";

/**
 * Whether a request is the person's: signed in as the person; signed out, which the person mends
 * by signing in again; unavailable, when the keys to check it with cannot be read, which signing in
 * again does not mend; or signed in, but not as the person.
 */
export type SignIn = SignedIn | "signed_out" | "unavailable" | NotThePersons;

/** The one way Access signs its tokens: RS256. */
export const ACCESS_SIGNING = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

/**
 * The Access a Deployment sits behind: its application, the keys its team signs with, and the
 * person's Google address, the only one let in.
 */
export type Access = { keySet: AccessKeySet; application: AccessApplication; signInEmail: string };

/** An email as compared: neither its case nor the spaces around it tell two apart. */
const comparable = (email: string) => email.trim().toLowerCase();

/**
 * Whether claims Access signed carry the person's address, and how they signed in, or why they
 * are not the person's.
 */
function whose(claims: Claims, signInEmail: string): SignedIn | NotThePersons {
  if (!signInEmail) return "unset";
  if (typeof claims.email !== "string" || !comparable(claims.email)) return "none";
  if (comparable(claims.email) !== signInEmail) return "other";
  // Present whatever its value, which Cloudflare does not document.
  return "oauth" in claims ? "signed_in_through_oauth" : "signed_in";
}

/**
 * How long after a read that has ended, counted from when it began, the keys are not read again,
 * so tokens naming a key Access does not publish cannot make the gate fetch on every request.
 * Requests that arrive while a read is under way each read too (AccessGate).
 */
const REREAD_AFTER = 10_000;

/** How long keys once read are trusted, so a key Access has withdrawn stops working. */
const KEYS_KEPT_FOR = 60 * 60_000;

type Claims = {
  aud?: unknown;
  iss?: unknown;
  exp?: unknown;
  nbf?: unknown;
  // Access puts the Google address on the token of every request it lets through, a hosted
  // client's as well as a browser's: seen in Workers Logs on 2026-11-22 for Claude on the web,
  // ChatGPT on the web and Claude Code, though Cloudflare's docs do not say so.
  email?: unknown;
  // Access puts this on the token of a client it signed in through managed OAuth, and not on a
  // browser's: seen in Workers Logs on 2026-11-24 for Claude Code, on MCP and on the tool endpoint,
  // though Cloudflare's docs do not say so. Only whether it is there counts.
  oauth?: unknown;
};

function base64urlBytes(part: string): Uint8Array<ArrayBuffer> {
  const base64 = part.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function base64urlJson(part: string): unknown {
  return JSON.parse(new TextDecoder().decode(base64urlBytes(part)));
}

/** The parts of a token, or null when it is no token signed the way Access signs. */
function tokenParts(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header = "", payload = "", signature = ""] = parts;
  try {
    const { alg, kid } = base64urlJson(header) as { alg?: unknown; kid?: unknown };
    const claims = base64urlJson(payload);
    if (alg !== "RS256" || typeof kid !== "string") return null;
    if (typeof claims !== "object" || claims === null) return null;
    return {
      kid,
      claims: claims as Claims,
      signed: new TextEncoder().encode(`${header}.${payload}`),
      signature: base64urlBytes(signature),
    };
  } catch {
    return null;
  }
}

/** Whether the claims are this application's, from this team, and good at this time. */
function claimsHold(claims: Claims, application: AccessApplication, now: number): boolean {
  if (!application.teamDomain || !application.audience) return false;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(application.audience)) return false;
  if (claims.iss !== application.teamDomain) return false;
  if (typeof claims.exp !== "number" || now >= claims.exp * 1000) return false;
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || now < claims.nbf * 1000)) {
    return false;
  }
  return true;
}

/**
 * The check every request passes before anything else: that Access signed its token, and that the
 * token carries the person's address. It reads the keys and trusts them for an hour, reading them
 * again sooner when a token names a key it does not hold, as after Access rotates its keys, but,
 * once a read has ended, worked or not, not again within ten seconds of when it began. Requests
 * that arrive while a read is under way, as a reload's do on a new isolate, read the keys too
 * rather than wait on it: a Worker request cannot count on I/O another request started, which ends
 * if that one is cancelled. Reads that overlap can end in any order, so the gate keeps the keys of
 * the read that began last of those that brought keys.
 */
export class AccessGate {
  readonly #keySet: AccessKeySet;
  readonly #application: AccessApplication;
  readonly #signInEmail: string;
  #keys = new Map<string, CryptoKey>();
  /** When the read whose keys the gate holds began. */
  #heldReadBegan: number | null = null;
  /**
   * How many reads have begun, and which of them brought the keys the gate holds: reads are put
   * in order by this count, since requests of one burst can arrive at the same time.
   */
  #readsBegun = 0;
  #heldRead = 0;
  /** When the latest-begun of the reads that have ended, worked or not, began. */
  #endedReadBegan: number | null = null;

  constructor({ keySet, application, signInEmail }: Access) {
    this.#keySet = keySet;
    // Access names its team without a trailing slash, however the Deployment's setting is typed.
    this.#application = { ...application, teamDomain: application.teamDomain.replace(/\/+$/, "") };
    this.#signInEmail = comparable(signInEmail);
  }

  async check(token: string | null, now: number): Promise<SignIn> {
    const parts = token ? tokenParts(token) : null;
    if (!parts || !claimsHold(parts.claims, this.#application, now)) return "signed_out";

    const kept = this.#heldReadBegan !== null && now - this.#heldReadBegan < KEYS_KEPT_FOR;
    let key = kept ? this.#keys.get(parts.kid) : undefined;
    if (!key) {
      // Whether the token is good cannot be told until the keys are read again, which signing
      // in again would not hasten.
      const ended = this.#endedReadBegan;
      if (ended !== null && now - ended < REREAD_AFTER) return "unavailable";
      let read: Map<string, CryptoKey>;
      try {
        read = await this.#read(now);
      } catch (error) {
        if (error instanceof KeySetUnreachable) return "unavailable";
        throw error;
      } finally {
        // Another read may have ended meanwhile, having begun later.
        this.#endedReadBegan = Math.max(this.#endedReadBegan ?? now, now);
      }
      key = read.get(parts.kid);
      if (!key) return "signed_out";
    }

    const verified = await crypto.subtle.verify(ACCESS_SIGNING, key, parts.signature, parts.signed);
    return verified ? whose(parts.claims, this.#signInEmail) : "signed_out";
  }

  /**
   * The keys published now, held unless a read that began later has brought its keys meanwhile;
   * then that read's keys, which know better what Access has withdrawn.
   */
  async #read(now: number): Promise<Map<string, CryptoKey>> {
    this.#readsBegun += 1;
    const read = this.#readsBegun;
    const published = await this.#keySet.keys();
    const keys = new Map<string, CryptoKey>();
    for (const { kid, kty, n, e } of published) {
      if (kty !== "RSA" || !n || !e) continue;
      try {
        keys.set(
          kid,
          await crypto.subtle.importKey("jwk", { kty, n, e }, ACCESS_SIGNING, false, ["verify"]),
        );
      } catch {
        // A key that cannot be read verifies nothing; the others still do.
      }
    }
    if (read > this.#heldRead) {
      this.#keys = keys;
      this.#heldRead = read;
      this.#heldReadBegan = now;
    }
    return this.#keys;
  }
}
