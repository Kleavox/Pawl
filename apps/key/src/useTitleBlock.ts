import type { Identity } from "@pawl/protocol";
import { FIRST_LETTER, type TitleBlockProps } from "@pawl/ui";
import { useEffect, useState } from "react";

import { rackOf, REST_SECONDS, type PassState } from "./flow";
import { api } from "./helpers";
import type { SessionResponse } from "./types";

export interface Client {
  name: string;
  host: string | null;
  origin: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

export function clientIdOf(
  search: string,
  returnTo: string | null,
): string | null {
  const own = new URLSearchParams(search).get("client_id");
  if (own) return own;
  if (returnTo === null) return null;
  try {
    return new URL(returnTo).searchParams.get("client_id") || null;
  } catch {
    return null;
  }
}

export function useClient(id: string | null): Client | null {
  const [client, setClient] = useState<Client | null>(null);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    api<Partial<Client>>(`/api/client?client_id=${encodeURIComponent(id)}`)
      .then((found) => {
        if (!live || typeof found.name !== "string") return;
        setClient({
          name: found.name,
          host: typeof found.host === "string" ? found.host : null,
          origin: typeof found.origin === "string" ? found.origin : null,
        });
      })
      .catch(() => {
        if (live) setClient(null);
      });
    return () => {
      live = false;
    };
  }, [id]);
  return client;
}

function sessionWords(
  state: PassState,
  user: Identity | null,
  expiresAt: string | undefined,
  now: number = Date.now(),
): string {
  if (state.view === "slipped") return "ENDED";
  if (state.view === "released") return "RELEASED";
  if (state.locked) {
    return `LOCKED ${Math.ceil((state.rest ?? REST_SECONDS) / 60)} MIN`;
  }
  if (user?.username) {
    const left =
      expiresAt === undefined
        ? Number.NaN
        : Math.ceil((Date.parse(expiresAt) - now) / DAY);
    return `ENGAGED · ${Number.isFinite(left) && left >= 0 ? left : "--"} DAYS`;
  }
  const rack = rackOf(state.view);
  return rack === null ? "NOT ENGAGED" : `TOOTH ${rack.at} OF ${rack.of}`;
}

export function useTitleBlock(input: {
  state: PassState;
  user: Identity | null;
  client: Client | null;
  expiresAt?: string;
}): TitleBlockProps {
  const engaged = Boolean(input.user?.username);
  const [read, setRead] = useState<string | undefined>();
  const expiresAt = input.expiresAt ?? read;
  useEffect(() => {
    if (!engaged || input.expiresAt !== undefined) return;
    let live = true;
    api<SessionResponse>("/api/session")
      .then((session) => {
        if (live && typeof session.expiresAt === "string") {
          setRead(session.expiresAt);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [engaged, input.expiresAt]);
  return {
    client: input.client?.name ?? "—",
    holder:
      input.user?.username || (input.state.view === "released" ? "—" : "GUEST"),
    session: sessionWords(input.state, input.user, expiresAt),
    rev: FIRST_LETTER,
  };
}
