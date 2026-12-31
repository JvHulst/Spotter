// Push server for Spotter's rest alerts: a Cloudflare Worker with Durable Objects, deployed with
// push/deploy.py.
//
// The app asks for an alert at a time, with a message it encrypted for the device (RFC 8291),
// and may cancel it. Every device has a Durable Object of its own, named by its push endpoint,
// so devices cannot affect each other. It keeps one pending alert and nothing once the alert is
// sent. At the time of the alert, its alarm sends the message to the push endpoint, signed with
// this server's VAPID key (RFC 8292). The object named "main" creates that key on first use and
// keeps it.
//
//   GET  /key       {key}: the public VAPID key, for PushManager.subscribe
//   POST /schedule  {endpoint, at, body}: send body (base64url) to endpoint at `at` (ms since 1970)
//   POST /cancel    {endpoint}: drop the pending alert of endpoint
//
// POST bodies are JSON sent as text/plain, the way navigator.sendBeacon sends them. A request
// from another site gets status 403, one over the rate limit 429, and an invalid one 400.
//
// deploy.py sets SITES (the origins of the apps this server is for, separated by spaces),
// CONTACT (the app's address, given to the push services) and LIMIT (the rate limiter).

/** Hosts of the browsers' push services; other endpoints are refused, so the server cannot be
 *  used to send requests elsewhere. */
const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;
const MAX_AHEAD = 2 * 3600 * 1000;
const MAX_ENDPOINT = 1000;
const MAX_BODY = 5000;
const MAX_REQUEST = MAX_ENDPOINT + MAX_BODY + 200;

const status = (code) => new Response(null, { status: code });
const objectNamed = (env, name) => env.SCHEDULER.get(env.SCHEDULER.idFromName(name));
const serverKeys = async (env) => (await objectNamed(env, "main").fetch("https://object/keys")).json();

export default {
  async fetch(request, env) {
    const response = request.method === "OPTIONS" ? status(204) : await answer(request, env);
    const out = new Response(response.body, response);
    out.headers.set("Access-Control-Allow-Origin", "*");
    out.headers.set("Access-Control-Allow-Headers", "Content-Type");
    return out;
  },
};

async function answer(request, env) {
  const { pathname } = new URL(request.url);
  const isKey = request.method === "GET" && pathname === "/key";
  if (!isKey && !(request.method === "POST" && ["/schedule", "/cancel"].includes(pathname))) return status(404);
  // From a page with a no-referrer policy, such as Spotter's, a browser may send a beacon with
  // "Origin: null". So a POST is refused only when it names another site.
  const origin = request.headers.get("Origin") ?? "null";
  if (!env.SITES.split(" ").includes(origin) && (isKey || origin !== "null")) return status(403);
  if (!(await env.LIMIT.limit({ key: network(request) })).success) return status(429);
  if (isKey) return Response.json({ key: (await serverKeys(env)).publicKey });
  const job = await readJob(request);
  if (!validEndpoint(job?.endpoint) || (pathname === "/schedule" && !validAlert(job))) return status(400);
  return objectNamed(env, job.endpoint).fetch(`https://object${pathname}`, {
    method: "POST", body: JSON.stringify({ endpoint: job.endpoint, at: job.at, body: job.body }),
  });
}

/** The sender for the rate limit: an IPv4 address, or the first half of an IPv6 address, which
 *  is the part that one connection keeps. */
function network(request) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}

/** The JSON in a request, or null if it is invalid or too long. Reading stops at the limit. */
async function readJob(request) {
  const decoder = new TextDecoder();
  const reader = request.body?.getReader();
  let text = "";
  for (let size = 0; reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_REQUEST) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function validEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.test(url.hostname) && endpoint.length <= MAX_ENDPOINT;
  } catch {
    return false;
  }
}

const validAlert = ({ at, body }) => typeof at === "number" && Math.abs(at - Date.now()) < MAX_AHEAD
  && typeof body === "string" && body.length <= MAX_BODY && /^[\w-]+$/.test(body);

export class Scheduler {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.storage = ctx.storage;
    this.env = env;
  }

  /** Requests from the Worker above, which checks them, and from other objects of this class. */
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/keys") return Response.json(await this.keys());
    if (pathname === "/schedule") {
      const job = await request.json();
      await this.storage.put("job", job);
      await this.storage.setAlarm(job.at);
    } else {
      await this.storage.deleteAlarm();
      await this.storage.deleteAll();
    }
    return status(204);
  }

  /** Send the pending alert, unless the app cancels or replaces it before the key is here. */
  async alarm() {
    const job = await this.storage.get("job");
    if (!job) return;
    const keys = await serverKeys(this.env);
    if ((await this.storage.get("job"))?.at !== job.at) return;
    await this.storage.deleteAll();
    await send(job, keys, this.env.CONTACT).catch(() => {});
  }

  /** The VAPID key pair as {publicKey (base64url, raw), privateKey (JWK)}, created once. */
  keys() {
    this.vapid ??= this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.storage.get("vapid");
      if (stored) return stored;
      const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
      const vapid = {
        publicKey: toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
        privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
      };
      await this.storage.put("vapid", vapid);
      return vapid;
    });
    return this.vapid;
  }
}

/** Send an alert to its push endpoint (RFC 8030), authorized by a VAPID token (RFC 8292). */
export async function send(job, { publicKey, privateKey }, contact) {
  const key = await crypto.subtle.importKey("jwk", privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const token = await signJwt({ aud: new URL(job.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 1800, sub: contact }, key);
  return fetch(job.endpoint, {
    method: "POST",
    headers: {
      TTL: "120", Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
      Authorization: `vapid t=${token}, k=${publicKey}`,
    },
    body: fromBase64(job.body),
  });
}

/** A JSON Web Token signed with ES256; WebCrypto's ECDSA signature is the r‖s form JWT needs. */
async function signJwt(claims, key) {
  const part = (value) => toBase64(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${toBase64(new Uint8Array(signature))}`;
}

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64 = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
