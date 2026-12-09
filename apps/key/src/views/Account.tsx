import type { Identity } from "@pawl/protocol";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { errorMessage } from "../api";
import { TABS } from "../flow";
import { api } from "../helpers";
import type { ConnectedApp, DeviceSession, Passkey, SignIn } from "../types";
import { failed, useFollowEnd, usePass } from "./context";
import { AppsStep, DevicesStep, useReadAgain } from "./Lists";
import { ProfileKeyStep, ProfileNameStep, ProfileStep } from "./Profile";
import { RegistrySteps } from "./Registry";
import { DeleteStep, SecurityStep } from "./Security";

const REGISTRY_AT = TABS.length - 1;

export function sectionsFor(user: Identity | null): typeof TABS {
  return user?.role === "ADMIN" ? TABS : TABS.slice(0, REGISTRY_AT);
}

export interface Listed<T> {
  items: T[] | undefined;
  failed: string | null;
  reload: () => void;
  setItems: (items: T[]) => void;
}

function useListed<T>(path: string, field: string): Listed<T> {
  const [items, setItems] = useState<T[]>();
  const [failed, setFailed] = useState<string | null>(null);
  const follow = useFollowEnd();
  const reload = useCallback((): void => {
    setFailed(null);
    void api<Record<string, T[]>>(path)
      .then((body) => setItems(body[field]))
      .catch((cause) => {
        if (!follow(cause)) setFailed(errorMessage(cause));
      });
  }, [path, field, follow]);
  useEffect(reload, [reload]);
  return { items, failed, reload, setItems };
}

export function SignedIn(props: { user: Identity }): ReactNode {
  const pass = usePass();
  const { setSignIns } = pass;
  const [providers, setProviders] = useState<string[]>();
  const [accountFailed, setAccountFailed] = useState<string | null>(null);
  const latest = useRef(pass);
  latest.current = pass;
  const devices = useListed<DeviceSession>("/api/sessions", "sessions");
  const apps = useListed<ConnectedApp>("/api/account/grants", "grants");
  const passkeys = useListed<Passkey>("/api/passkeys", "passkeys");
  const signIns = useListed<SignIn>("/api/account/sign-ins?page=1", "signIns");

  const readAccount = useCallback((): void => {
    setAccountFailed(null);
    void api<{ user: Identity; providers: string[] }>("/api/account")
      .then((account) => {
        latest.current.setUser(account.user);
        setProviders(account.providers);
      })
      .catch((cause) => {
        setAccountFailed(errorMessage(cause));
        failed(latest.current, cause);
      });
  }, []);
  useEffect(readAccount, [readAccount]);

  useReadAgain(
    { items: providers, failed: accountFailed, reload: readAccount },
    pass.state.view === "profile",
  );

  useReadAgain(devices, pass.state.view === "devices");
  useReadAgain(apps, pass.state.view === "apps");
  useReadAgain(passkeys, pass.state.view === "security");
  useReadAgain(signIns, pass.state.view === "security");

  useEffect(() => {
    setSignIns(signIns.items);
  }, [signIns.items]);

  useEffect(() => () => setSignIns(undefined), []);

  return (
    <>
      <ProfileStep user={props.user} providers={providers} />
      <ProfileNameStep user={props.user} />
      <ProfileKeyStep
        onPassword={() =>
          setProviders((current) =>
            current === undefined || current.includes("password")
              ? current
              : [...current, "password"],
          )
        }
      />
      <DevicesStep list={devices} />
      <AppsStep list={apps} />
      <SecurityStep
        passkeys={passkeys}
        signIns={signIns}
        password={
          providers === undefined ? undefined : providers.includes("password")
        }
      />
      <DeleteStep user={props.user} />
      {props.user.role === "ADMIN" && <RegistrySteps />}
    </>
  );
}
