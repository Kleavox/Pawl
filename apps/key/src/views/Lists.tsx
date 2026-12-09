import { Banner, Button, ListRow, Stamp } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { apiFetch } from "../api";
import { pageOf, type PassView } from "../flow";
import { api } from "../helpers";
import { stampIn, strikeFold, strikeFoldAll, type Folding } from "../motion";
import type { ConnectedApp, DeviceSession } from "../types";
import { agoOf, dayOf } from "../when";
import type { Listed } from "./Account";
import {
  begin,
  done,
  failed,
  Frame,
  usePass,
  withConfirmation,
} from "./context";
import {
  LINK,
  Loader,
  Note,
  PlainButton,
  ROW_TOOL,
  ROWS,
  Title,
} from "./panel";

const PAGER =
  "type-data flex w-full min-w-0 items-center justify-center gap-[20px] text-ink-muted";

const PAGE_STEP =
  "type-body-m m-0 cursor-pointer border-0 bg-transparent px-[12px] py-0 text-ink-strong aria-disabled:text-ink-muted";

const ROW = '[data-part="row"]';

const PAWL = '[data-part="pawl"]';

function Pager(props: {
  page: number;
  pages: number;
  active: boolean;
  onStep: (step: 1 | -1) => void;
}): ReactNode {
  const step = useRef(props.onStep);
  step.current = props.onStep;
  const last = props.pages - 1;
  const at = useRef(props.page);
  at.current = props.page;
  useEffect(() => {
    if (!props.active || props.pages < 2) return;
    const key = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (event.key === "ArrowLeft" && at.current > 0) {
        event.preventDefault();
        step.current(-1);
      }
      if (event.key === "ArrowRight" && at.current < last) {
        event.preventDefault();
        step.current(1);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [props.active, props.pages]);
  if (props.pages < 2) return null;
  return (
    <div className={PAGER} data-part="pager">
      <PlainButton
        className={PAGE_STEP}
        aria-label="Previous page"
        inactive={props.page === 0}
        onClick={() => props.onStep(-1)}
      >
        ‹
      </PlainButton>
      <span>{`${props.page + 1} / ${props.pages}`}</span>
      <PlainButton
        className={PAGE_STEP}
        aria-label="Next page"
        inactive={props.page >= last}
        onClick={() => props.onStep(1)}
      >
        ›
      </PlainButton>
    </div>
  );
}

export function Paged<T>(props: {
  view: PassView;
  items: readonly T[];
  row: (item: T, index: number) => ReactNode;
}): ReactNode {
  const pass = usePass();
  const { rows, page, pages } = pageOf(props.items, pass.state.page);
  return (
    <>
      <ul className={ROWS}>
        {rows.map((item, index) => props.row(item, page * 3 + index))}
      </ul>
      <Pager
        page={page}
        pages={pages}
        active={pass.state.view === props.view}
        onStep={(step) => pass.dispatch({ type: "page", step, total: pages })}
      />
    </>
  );
}

function SectionFrame(props: {
  name: PassView;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <Frame name={props.name} labelledBy={`${props.name}-title`} tells>
      <Title id={`${props.name}-title`}>{props.title}</Title>
      {props.children}
    </Frame>
  );
}

export function useReadAgain(
  list: { items: unknown; failed: string | null; reload: () => void },
  open: boolean,
): void {
  useEffect(() => {
    const loading = list.items === undefined && list.failed === null;
    if (open && !loading) list.reload();
  }, [open]);
}

export function foldAway(
  row: HTMLElement | null,
  remove: () => void,
  more: Folding = {},
): void {
  if (row === null) {
    remove();
    return;
  }
  strikeFold(row, { ...more, onFolded: () => flushSync(remove) });
}

export function rowOf(event: MouseEvent<HTMLElement>): HTMLElement | null {
  return event.currentTarget.closest<HTMLElement>(ROW);
}

export function Unread(props: {
  text: string;
  onRetry: () => void;
}): ReactNode {
  return (
    <Note tone="tries">
      <span>{props.text}</span>{" "}
      <button className={LINK} type="button" onClick={props.onRetry}>
        Try again
      </button>
    </Note>
  );
}

export function DevicesStep(props: { list: Listed<DeviceSession> }): ReactNode {
  const pass = usePass();
  const { items: devices } = props.list;

  async function revoke(device: DeviceSession, row: HTMLElement | null) {
    begin(pass);
    try {
      await apiFetch(`/api/sessions/${encodeURIComponent(device.id)}`, {
        method: "DELETE",
      });
    } catch (cause) {
      failed(pass, cause);
      return;
    }
    foldAway(row, () => {
      props.list.setItems(
        (devices ?? []).filter((entry) => entry.id !== device.id),
      );
      done(pass, "Device signed out.");
    });
  }

  async function revokeAll(event: MouseEvent<HTMLElement>) {
    const panel = event.currentTarget.closest<HTMLElement>("[data-view-panel]");
    const rows = [
      ...(panel?.querySelectorAll<HTMLElement>("[data-sign-out]") ?? []),
    ].flatMap((button) => button.closest<HTMLElement>(ROW) ?? []);
    const pawl = panel?.closest("[data-camera]")?.querySelector(PAWL) ?? null;
    begin(pass);
    try {
      await withConfirmation(
        pass,
        () => api("/api/sessions/revoke-all", { keepCurrent: true }),
        "sign out everywhere else",
      );
    } catch (cause) {
      failed(pass, cause);
      return;
    }
    const kept = (): void => {
      props.list.setItems((devices ?? []).filter((entry) => entry.current));
      done(pass, "Signed out everywhere else.");
    };
    const folded = strikeFoldAll(rows, {
      pawl,
      onFolded: () => flushSync(kept),
    });
    if (folded.length === 0) kept();
  }

  return (
    <SectionFrame name="devices" title="Devices.">
      {devices === undefined ? (
        props.list.failed === null ? (
          <Loader />
        ) : (
          <Unread text={props.list.failed} onRetry={props.list.reload} />
        )
      ) : devices.length === 0 ? (
        <Note tone="line">No device is signed in.</Note>
      ) : (
        <Paged
          view="devices"
          items={devices}
          row={(device) => {
            const label = device.device ?? "Unknown device";
            const when = new Date(device.createdAt).toLocaleString();
            return (
              <ListRow
                key={device.id}
                title={label}
                meta={`${device.place ?? "--"} · ${device.current ? "now · THIS DEVICE" : agoOf(device.lastSeenAt)}`}
                action={
                  device.current ? undefined : (
                    <PlainButton
                      className={ROW_TOOL}
                      data-sign-out=""
                      aria-label={`Sign out ${label}, signed in ${when}`}
                      inactive={pass.state.busy}
                      onClick={(event) => void revoke(device, rowOf(event))}
                    >
                      Sign out
                    </PlainButton>
                  )
                }
              />
            );
          }}
        />
      )}
      <Button
        kind="secondary"
        inactive={pass.state.busy}
        onClick={(event) => void revokeAll(event)}
      >
        Sign out everywhere else
      </Button>
    </SectionFrame>
  );
}

export function AppsStep(props: { list: Listed<ConnectedApp> }): ReactNode {
  const pass = usePass();
  const { items: apps } = props.list;
  const [denied, setDenied] = useState<ConnectedApp | null>(null);
  const holder = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (denied === null) return;
    const stamp = holder.current?.querySelector('[data-part="stamp"]');
    const row = holder.current?.closest<HTMLElement>(ROW) ?? null;
    if (stamp) stampIn(stamp, 0, BAR.rows.deny);
    foldAway(
      row,
      () => {
        props.list.setItems(
          (apps ?? []).filter((entry) => entry.clientId !== denied.clientId),
        );
        setDenied(null);
        done(pass, `${denied.name} disconnected.`);
      },
      { after: BAR.rows.deny },
    );
  }, [denied]);

  async function disconnect(app: ConnectedApp): Promise<void> {
    begin(pass);
    try {
      await apiFetch(
        `/api/account/grants/${encodeURIComponent(app.clientId)}`,
        { method: "DELETE" },
      );
    } catch (cause) {
      failed(pass, cause);
      return;
    }
    setDenied(app);
  }

  return (
    <SectionFrame name="apps" title="Apps.">
      {apps === undefined ? (
        props.list.failed === null ? (
          <Loader />
        ) : (
          <Unread text={props.list.failed} onRetry={props.list.reload} />
        )
      ) : apps.length === 0 ? (
        <Note tone="line">No outside app is connected yet.</Note>
      ) : (
        <Paged
          view="apps"
          items={apps}
          row={(app) => (
            <ListRow
              key={app.clientId}
              title={app.name}
              meta={`${app.sector} · ${app.scopes.join(", ")} · since ${dayOf(app.createdAt)}`}
              action={
                denied?.clientId === app.clientId ? (
                  <div ref={holder}>
                    <Stamp kind="denied" lines={["DENIED", "THIS APP"]} />
                  </div>
                ) : (
                  <PlainButton
                    className={ROW_TOOL}
                    aria-label={`Disconnect ${app.name}`}
                    inactive={pass.state.busy}
                    onClick={() => void disconnect(app)}
                  >
                    Disconnect
                  </PlainButton>
                )
              }
            />
          )}
        />
      )}
      <Banner
        kind="info"
        word={
          <button
            className={LINK}
            type="button"
            onClick={() => pass.dispatch({ type: "note", number: 2 })}
          >
            NOTE 2
          </button>
        }
      >
        Each app holds its own ID for you. Disconnect and it must ask again;
        first-party apps just sign you in again.
      </Banner>
    </SectionFrame>
  );
}
