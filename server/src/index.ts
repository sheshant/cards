// The Worker's front door: checks where a connection comes from, then hands it to the room
// for its 6-digit code.

import type { Env } from "./room.ts";

export { Room } from "./room.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");

    const match = url.pathname.match(/^\/ws\/([1-9]\d{5})$/);
    if (!match) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });

    // Only our website and apps may open game connections.
    const origin = request.headers.get("Origin") ?? "";
    const allowed = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
    if (!allowed.includes(origin)) return new Response("Forbidden", { status: 403 });

    const code = match[1];
    const forwarded = new Request(request);
    forwarded.headers.set("X-Room-Code", code);
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(forwarded);
  },
} satisfies ExportedHandler<Env>;
