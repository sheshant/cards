"use client";

// Keeps one live connection to a room on the game server, and quietly reconnects after a
// dropped signal, a locked phone or a refresh, so the player gets their seat and cards back.

import { useCallback, useEffect, useRef, useState } from "react";
import { onAppHidden } from "./native";
import { CLIENT_VERSION, type ClientMessage, type CreateOptions, type ErrorCode, type RoomView, type ServerMessage } from "@/engine/protocol.ts";

/** The game server. Empty on the live site until the Cloudflare server is switched on. */
export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || (process.env.NODE_ENV === "development" ? "ws://127.0.0.1:8787" : "");

/** Rejections that retrying can't fix. */
const FINAL: ErrorCode[] = ["not-found", "full", "started", "taken"];

export type ConnState = "connecting" | "open" | "reconnecting";

export interface RoomConnection {
  room: RoomView | null;
  conn: ConnState;
  /** A message to show the player (e.g. an illegal move). `id` changes for each new message. */
  notice: { id: number; text: string } | null;
  /** The server's clock minus this device's, for countdowns. */
  skew: number;
  /** Set when the room can't be used any more; the app should go back home. */
  ended: { code: ErrorCode | "closed"; message: string } | null;
  send: (msg: ClientMessage) => void;
  leave: () => void;
}

/** Give the component using this a `key` of the room code, so a new code starts fresh. */
export function useRoom(code: string | null, getToken: () => Promise<string>, create?: CreateOptions): RoomConnection {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [conn, setConn] = useState<ConnState>("connecting");
  const [notice, setNotice] = useState<RoomConnection["notice"]>(null);
  const [skew, setSkew] = useState(0);
  const [ended, setEnded] = useState<RoomConnection["ended"]>(null);
  const ws = useRef<WebSocket | null>(null);
  /** True once the server has let this connection in: anything sent earlier would be lost. */
  const ready = useRef(false);
  const stop = useRef(false);
  const created = useRef(false);
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);

  useEffect(() => {
    if (!code) return;
    stop.current = false;
    created.current = !create;
    // Off once this effect is cleaned up, so its closing socket can't reconnect or replace a newer one.
    let live = true;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (!live || stop.current) return;
      const socket = new WebSocket(`${SERVER_URL}/ws/${code}`);
      ws.current = socket;
      ready.current = false;
      socket.onopen = async () => {
        try {
          const token = await tokenRef.current();
          if (!live || socket.readyState !== WebSocket.OPEN) return;
          socket.send(JSON.stringify({ t: "hello", v: CLIENT_VERSION, token, create: created.current ? undefined : create } satisfies ClientMessage));
        } catch {
          socket.close();
        }
      };
      socket.onmessage = (e) => {
        if (!live) return;
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.t === "room") {
          attempt = 0;
          ready.current = true;
          created.current = true;
          setConn("open");
          setSkew(msg.room.now - Date.now());
          setRoom(msg.room);
        } else if (msg.t === "error") {
          if (FINAL.includes(msg.code)) {
            stop.current = true;
            setEnded({ code: msg.code, message: msg.message });
          } else if (msg.code !== "auth") setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: msg.message }));
        } else if (msg.t === "closed") {
          stop.current = true;
          setEnded({ code: "closed", message: msg.message });
        }
      };
      socket.onclose = () => {
        if (!live) return;
        if (ws.current === socket) {
          ws.current = null;
          ready.current = false;
        }
        if (stop.current) return;
        setConn("reconnecting");
        // Back off gently: 0.5s, 1s, 2s, then every 4s.
        retry = setTimeout(connect, Math.min(4000, 500 * 2 ** attempt++));
      };
    };
    connect();

    // Come back straight away when the phone wakes up or the network returns.
    const wake = () => {
      if (document.visibilityState === "visible" && !ws.current && !stop.current) {
        clearTimeout(retry);
        attempt = 0;
        connect();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    // The app coming back from the background (Android doesn't always report it as a visibility change).
    const offApp = onAppHidden((hidden) => {
      if (!hidden && !ws.current && !stop.current) {
        clearTimeout(retry);
        attempt = 0;
        connect();
      }
    });
    return () => {
      live = false;
      stop.current = true;
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      offApp();
      ws.current?.close();
      ws.current = null;
      ready.current = false;
    };
    // `create` only matters for the first connection to a new code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const send = useCallback((msg: ClientMessage) => {
    if (ready.current && ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
    // Not saved up for later: by the time the connection is back, the move may no longer make sense.
    else if (msg.t !== "leave") setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: "You're reconnecting. Try that again in a moment." }));
  }, []);

  const leave = useCallback(() => {
    send({ t: "leave" });
    stop.current = true;
  }, [send]);

  return { room, conn, notice, skew, ended, send, leave };
}
