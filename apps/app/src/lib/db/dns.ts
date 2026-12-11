import "server-only";

import { setServers } from "node:dns";

/**
 * Cloudflare WARP (and similar VPNs) install a local DNS proxy on 127.0.2.x.
 * Node's c-ares inherits those from Windows DNS discovery, and while WARP's
 * engine is starting or reconnecting it refuses queries with ECONNREFUSED.
 * That kills the initial `mongodb+srv://` SRV lookup, and because Better Auth
 * does not retry index creation until restart, the dev server stays broken
 * until it is restarted.
 *
 * Point c-ares at public resolvers instead. This only affects `dns.resolve*`
 * (c-ares), not `dns.lookup` (the OS resolver used by fetch/HTTP), so local
 * hostnames keep resolving normally.
 *
 * Opt-in: set `MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8` (see internal-docs/DEVELOPMENT.md).
 * Unset in CI/production, where the platform resolver is correct.
 */
const servers = process.env.MONGODB_DNS_SERVERS?.split(",")
  .map((server) => server.trim())
  .filter(Boolean);

if (servers?.length) {
  setServers(servers);
}
