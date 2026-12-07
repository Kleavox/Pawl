import {
  ACTIONS,
  BUTTON,
  BUTTON_PRIMARY,
  EYEBROW,
  HEADING,
  renderMachinePage,
  TEXT,
} from "./MachinePage";

export type LogoutPageOptions = {
  home: string;
  siteName: string;
  ask?: { fields: Record<string, string> };
};

export function renderLogoutPage(options: LogoutPageOptions): string {
  const { ask, home, siteName } = options;
  if (ask === undefined) {
    return renderMachinePage({
      title: `Signed out · ${siteName}`,
      status: "SIGNED OUT",
      sub: "SESSION ENDED",
      rootOrigin: home,
      siteName,
      caption: "GO back",
      keys: { go: { kind: "link", href: `${home}/` } },
      children: (
        <>
          <p className={EYEBROW}>Signed out</p>
          <h1 className={HEADING}>{`You are signed out of ${siteName}`}</h1>
          <p className={TEXT}>
            This browser no longer holds a {siteName} session.
          </p>
          <div className={ACTIONS}>
            <a className={BUTTON_PRIMARY} href={`${home}/`}>
              {`Back to ${siteName}`}
            </a>
          </div>
        </>
      ),
    });
  }
  return renderMachinePage({
    title: `Sign out of ${siteName}`,
    status: "SIGN OUT",
    sub: "NOTHING ENDED YET",
    rootOrigin: home,
    siteName,
    caption: "CLR stay · GO sign out",
    keys: {
      clr: { kind: "link", href: `${home}/` },
      go: { kind: "submit", form: "logout" },
    },
    children: (
      <>
        <p className={EYEBROW}>Sign out</p>
        <h1 className={HEADING}>{`Sign out of ${siteName}?`}</h1>
        <p className={TEXT}>
          This ends the {siteName} session in this browser. Apps you signed in
          to are told, and ask you to sign in again.
        </p>
        <form
          id="logout"
          className={ACTIONS}
          method="post"
          action="/oauth/logout"
        >
          {Object.entries(ask.fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <a className={BUTTON} href={`${home}/`}>
            Stay signed in
          </a>
          <button className={BUTTON_PRIMARY} type="submit">
            Sign out
          </button>
        </form>
      </>
    ),
  });
}
