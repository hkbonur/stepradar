# ADR 0017: Stepradar runs on the operator's machine only

**Status**: accepted, 2026-12-05. Amends ADR 0001 (the Cloudflare app) and ADR 0009 (decision 1 and its consequence on auth).

## Context

A production-readiness audit found that no public Convex function checks who calls it. The studio, the plugin and the extension reach the backend with no credential; only Submit needs the studio key, and only the extension's HTTP routes need its token, which any caller of the public `createToken` action can mint. ADR 0009 accepted this for a backend on localhost. Two things stood against it:

- The Docker backend published its ports on every network interface, so anyone on the operator's Wi-Fi could read every draft, mint an extension token and have a reply posted from the operator's Reddit account.
- `CLAUDE.md` named a Cloudflare deploy of the studio and a Convex cloud deploy as the way to ship. Either would put the whole workspace on the internet with no sign-in.

Checking a workspace secret in every public function, and handing it to the plugin and the extension, is a large change. The operator chose not to build it now.

## Decision

1. **Stepradar runs on the operator's machine, and nowhere else.** The backend, the studio, the plugin and the extension talk over loopback. There is no cloud deployment of the studio or the backend: the Cloudflare deploy (`wrangler.toml`, the studio's `deploy` script) is removed.
2. **The local backend listens on loopback only.** `docker-compose.yml` publishes 3220 and 3221 on `127.0.0.1`, on an image pinned by digest, so a pull never brings a backend nobody tested against the stored data.
3. **Auth stays as ADR 0009 left it**: the studio key for Submit, the extension's token for its routes. Every other public function answers any caller that reaches loopback.

## Consequences

- Nothing outside the operator's machine can reach the backend. A page open in the operator's browser still can, through the WebSocket, which is what the studio key guards against on Submit.
- Shipping Stepradar to anyone but its operator, or hosting it, needs auth first: a workspace secret checked in every public function, given to the plugin by `pnpm stepradar` and to the extension when it pairs, with `createToken` and the studio key's reset behind it. That is a new ADR.
- The extension's host permissions stay `127.0.0.1` and `localhost`, and the HTTP routes need no CORS.
- A Node action calls the backend back through `host.docker.internal`, which reaches a loopback-only port on OrbStack. On Linux's host-gateway it may not; a recreate of the container is the test.
- CI (`.github/workflows/ci.yml`) checks every push with no deployment and no secrets: it writes `_generated` from the source alone.
