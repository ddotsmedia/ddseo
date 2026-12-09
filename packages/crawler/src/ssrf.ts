import ipaddr from "ipaddr.js";
import { lookup as dnsLookup } from "node:dns";
import type { LookupFunction } from "node:net";

/** Blueprint §8 crawler isolation: only public unicast destinations are reachable. */
export function isBlockedIp(ip: string, allowLoopback = false): boolean {
  if (!ipaddr.isValid(ip)) return true;
  let addr = ipaddr.parse(ip);
  if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) addr = (addr as ipaddr.IPv6).toIPv4Address();
  const range = addr.range();
  return range !== "unicast" && !(allowLoopback && range === "loopback");
}

export class BlockedDestinationError extends Error {
  constructor(public readonly target: string, reason: string) {
    super(`blocked destination ${target}: ${reason}`);
    this.name = "BlockedDestinationError";
  }
}

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata", "instance-data"]);

export interface GuardOptions {
  /** Tests only: allows loopback (127/8, ::1) fixtures on any port. Private, link-local
   *  and metadata ranges stay blocked. Never read from env or user input. */
  allowLoopbackForTesting?: boolean;
}

export function checkUrl(raw: string, opts: GuardOptions = {}): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new BlockedDestinationError(raw, "invalid url"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedDestinationError(raw, "protocol");
  if (u.username || u.password) throw new BlockedDestinationError(raw, "credentials in url");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (ipaddr.isValid(host) && isBlockedIp(host, opts.allowLoopbackForTesting)) throw new BlockedDestinationError(raw, "ip range");
  if (!opts.allowLoopbackForTesting) {
    const port = u.port || (u.protocol === "https:" ? "443" : "80");
    if (port !== "80" && port !== "443") throw new BlockedDestinationError(raw, "port");
    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".internal")) throw new BlockedDestinationError(raw, "hostname");
  }
  return u;
}

/** DNS lookup used for the actual socket: every resolved address is checked (defeats DNS rebinding). */
export function guardedLookup(opts: GuardOptions = {}): LookupFunction {
  return ((hostname: string, options: any, cb: any) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = addrs as unknown as { address: string; family: number }[];
      const bad = list.find((a) => isBlockedIp(a.address, opts.allowLoopbackForTesting));
      if (bad) return cb(new BlockedDestinationError(hostname, `resolves to ${bad.address}`));
      if (options?.all) return cb(null, list);
      const first = list[0];
      if (!first) return cb(new BlockedDestinationError(hostname, "no address"));
      cb(null, first.address, first.family);
    });
  }) as LookupFunction;
}
