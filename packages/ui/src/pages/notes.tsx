import type { ReactNode } from "react";

const EFFECTIVE = "8 December 2026";

export interface NotesFacts {
  root: string;
  host: string;
  contact: string;
}

const H2 = "type-body-strong m-0 mt-[14px] min-w-0 text-ink-strong";
const P = "type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]";
const LIST =
  "type-body-s m-0 flex min-w-0 list-disc flex-col gap-[4px] pl-[18px] text-ink-body [overflow-wrap:anywhere]";

function Part(props: { n: number; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={`note-${props.n}`}
      className="flex min-w-0 flex-col gap-[6px]"
    >
      <h2 id={`note-${props.n}`} className={H2}>
        {`${props.n}. ${props.title}`}
      </h2>
      {props.children}
    </section>
  );
}

function Mail(props: { contact: string }): ReactNode {
  return (
    <a href={`mailto:${props.contact}`} className="underline">
      {props.contact}
    </a>
  );
}

function Cookie(props: {
  name: string;
  what: string;
  lasts: string;
}): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-[2px]">
      <dt className="type-data min-w-0 text-ink-strong [overflow-wrap:anywhere]">
        {props.name}
      </dt>
      <dd className={P}>{`${props.what} Lasts: ${props.lasts}.`}</dd>
    </div>
  );
}

export function Privacy(props: NotesFacts): ReactNode {
  const { root, host, contact } = props;
  return (
    <>
      <p className={P}>
        {`Effective ${EFFECTIVE}. In one breath: Pawl keeps what it needs to sign you in and to show you who is signed in. That is your email, a username, a hash of a hash of your password if you set one, the public half of your passkeys, the devices that signed in, and which apps you let in. Nothing is sold and nothing is used for advertising or analytics.`}
      </p>
      <Part n={1} title="Who runs this">
        <p className={P}>
          {`Pawl at ${host} is run by the operator of ${root} ("we", "us"). We decide what is kept and why. Write to `}
          <Mail contact={contact} />
          {" with any question or request about your data."}
        </p>
      </Part>
      <Part n={2} title="What your key holds">
        <ul className={LIST}>
          <li>Your email address and whether it is verified.</li>
          <li>Your username, and your role: visitor or owner.</li>
          <li>When the key was made and when you last signed in.</li>
          <li>
            If you set a password: a salt and a hash of the verifier your
            browser derived from it. The password is stretched with Argon2 in
            your browser. Pawl never receives it and cannot read it back.
          </li>
          <li>
            For each passkey: its public key, a name, how many times it was
            used, when it was last used, and the kind of authenticator it
            reported.
          </li>
          <li>
            If you use Google or GitHub: the identifier that provider gives your
            account, and the email it reports for it. Your name is read and not
            kept.
          </li>
        </ul>
      </Part>
      <Part n={3} title="Devices and sign-in records">
        <ul className={LIST}>
          <li>
            Each sign-in session keeps a device label such as "Chrome on
            Windows", a place (city and country, as the connection reports it)
            and its times. A session ends after 7 days without use and never
            lasts past 30 days. Its record is cleared 30 days after it ends, the
            next time you sign in.
          </li>
          <li>
            Security records keep what happened, a keyed hash of your IP address
            (never the address), your browser's user-agent text and, for
            sign-ins, the place. They are dropped after 90 days, whenever
            anyone's next sign-in or error is recorded.
          </li>
          <li>
            A hash of a random token in your browser tells Pawl whether a device
            has signed in to your key before. Once your key has been used on one
            device, a sign-in from a new one gets you an email.
          </li>
        </ul>
      </Part>
      <Part n={4} title="Codes, links and human checks">
        <ul className={LIST}>
          <li>
            Email codes are stored as hashes and are good for 10 minutes. Three
            wrong tries in 15 minutes make an address rest until those 15
            minutes are over.
          </li>
          <li>
            Email-verification links are good for 30 minutes and password-reset
            links for 15 minutes, and are stored as hashes.
          </li>
          <li>
            Opening a verification link verifies the address and signs nobody
            in, not even the tab that asked for it. Opened on a different device
            or browser from the one that made the key, it verifies the address
            there, drops the password and passkeys set up so far, and you sign
            in with an email code.
          </li>
          <li>
            Rate-limit counters are keyed by a hash of your address or IP and
            expire within an hour.
          </li>
          <li>
            Cloudflare Turnstile checks you are human before you make a key, set
            or reset a password or delete your key, and when many failed
            sign-ins come from one browser.
          </li>
        </ul>
      </Part>
      <Part n={5} title="Apps you sign in to">
        <p className={P}>
          An outside app receives only what the consent page showed you: an ID
          made for that app alone, so two apps cannot match notes about you, and
          your username and email if it asked for them. Apps run by the operator
          are not asked, and also learn your role. A sign-in code handed to an
          app lasts 60 seconds, its tokens 10 minutes, and an outside app's
          refresh token 30 days. Apps that asked to be told get a signed message
          when your session ends. Your key lists every app you let in under 03
          Apps, where you can disconnect each one. What an app does next is
          covered by its own privacy policy.
        </p>
      </Part>
      <Part n={6} title="Cookies and browser storage">
        <p className={P}>
          Every cookie is needed to sign you in or keep you signed in, and each
          is HttpOnly, Secure and SameSite Lax. There are no analytics or
          advertising cookies. The last four entries are values kept by your
          browser, not cookies.
        </p>
        <dl className="m-0 flex min-w-0 flex-col gap-[8px]">
          <Cookie
            name="__Host-session"
            what="Your session."
            lasts="30 days at most, and the session ends sooner after 7 days without use"
          />
          <Cookie
            name="__Host-verified"
            what="That you passed the human check."
            lasts="24 hours, or 30 minutes for sensitive steps"
          />
          <Cookie
            name="__Host-device"
            what="The random token that tells Pawl a device is known."
            lasts="1 year"
          />
          <Cookie
            name="__Host-pawl_device"
            what="Up to three keys that signed in on this browser, so they skip the human check while someone elsewhere guesses."
            lasts="1 year"
          />
          <Cookie
            name="__Host-register"
            what="A key waiting for its email link."
            lasts="30 minutes"
          />
          <Cookie
            name="__Secure-pawl_oauth"
            what="Ties a Google or GitHub sign-in to this browser."
            lasts="10 minutes"
          />
          <Cookie
            name="pawl.sound"
            what="Whether you turned the sound on (local storage)."
            lasts="until you clear it"
          />
          <Cookie
            name="pawl.rev"
            what="The revision letter on the title block, which steps when you turn the wheel a full turn by hand (local storage)."
            lasts="until you clear it"
          />
          <Cookie
            name="pawl.passkey-offer"
            what="When Pawl may offer a passkey again (local storage)."
            lasts="until you clear it"
          />
          <Cookie
            name="pawl.away"
            what="That you left for Google or GitHub (session storage)."
            lasts="until you close the tab"
          />
        </dl>
      </Part>
      <Part n={7} title="Who processes data for us">
        <ul className={LIST}>
          <li>
            Cloudflare runs Pawl (Workers), stores keys, sessions and records
            (D1) and provides Turnstile.
          </li>
          <li>Resend delivers the emails we send you.</li>
          <li>Google and GitHub, only when you choose to sign in with them.</li>
        </ul>
        <p className={P}>
          Cloudflare operates worldwide, so data may be processed in countries
          other than yours.
        </p>
      </Part>
      <Part n={8} title="How long it is kept">
        <p className={P}>
          Your key and what hangs off it stay until you delete it. Sessions,
          codes, links, counters and records expire as written above.
        </p>
      </Part>
      <Part n={9} title="Your choices">
        <ul className={LIST}>
          <li>See and change your details under 01 Profile.</li>
          <li>Sign out any device under 02 Devices.</li>
          <li>Disconnect any app under 03 Apps.</li>
          <li>
            Delete your key under 04 Security. It removes your identities,
            passkeys, sessions, app grants and tokens, and the records that name
            you. Apps that asked to be told are sent a sign-out message.
          </li>
          <li>
            Ask for a copy of your data, or anything else about it, at{" "}
            <Mail contact={contact} />. You may also complain to the data
            protection authority where you live.
          </li>
        </ul>
      </Part>
      <Part n={10} title="Security">
        <p className={P}>
          Every connection is encrypted over HTTPS. Passwords never leave your
          browser, and tokens, codes and links are kept as hashes. No system is
          perfectly secure, and we will tell affected people promptly if
          something goes wrong.
        </p>
      </Part>
      <Part n={11} title="Children">
        <p className={P}>
          Pawl is not meant for anyone under 13, or under the age your country
          sets for consenting to online services if that is higher.
        </p>
      </Part>
      <Part n={12} title="Changes">
        <p className={P}>
          When this text changes in a way that matters, the effective date at
          its top changes with it.
        </p>
      </Part>
    </>
  );
}

export function Terms(props: NotesFacts): ReactNode {
  const { root, host, contact } = props;
  return (
    <>
      <p className={P}>
        {`Effective ${EFFECTIVE}. In one breath: use Pawl honestly, keep your password and passkeys to yourself, and know that you can leave whenever you like. Pawl is offered as it is.`}
      </p>
      <Part n={1} title="Agreement">
        <p className={P}>
          {`By making a key or signing in at ${host}, you accept these terms and the `}
          <a href="/notes/privacy" className="underline">
            privacy note
          </a>
          . If you do not accept them, do not use Pawl.
        </p>
      </Part>
      <Part n={2} title="What Pawl is">
        <p className={P}>
          {`Pawl is a sign-in service run by the operator of ${root}. One key signs you in to every app that works with it, each through the same standard OpenID Connect sign-in. Each app is its own service with its own terms.`}
        </p>
      </Part>
      <Part n={3} title="Your key">
        <ul className={LIST}>
          <li>Give an email address you control and keep it current.</li>
          <li>A key is for one person. Do not share it.</li>
          <li>
            You are responsible for what happens under your key. Sign out
            devices you no longer use, under 02 Devices.
          </li>
          <li>Usernames must not impersonate anyone or mislead.</li>
        </ul>
      </Part>
      <Part n={4} title="Your password and passkeys">
        <p className={P}>
          Your password never reaches us, so we cannot read it or recover it. If
          you forget it, you can set a new one from a link we email you. A
          passkey stays on your device. Keep both safe, and keep access to the
          email address on your key.
        </p>
      </Part>
      <Part n={5} title="Acceptable use">
        <p className={P}>Do not:</p>
        <ul className={LIST}>
          <li>try to get into keys that are not yours;</li>
          <li>guess passwords or codes, or reuse leaked credentials;</li>
          <li>get around the human check, rate limits or other protections;</li>
          <li>attack, overload, scrape or probe Pawl or the apps behind it;</li>
          <li>use Pawl to break the law or to harm others.</li>
        </ul>
      </Part>
      <Part n={6} title="Apps you connect">
        <p className={P}>
          When you allow an app, it receives only what the consent page showed.
          That app's own terms and privacy policy govern what it does next. You
          can disconnect any app at any time under 03 Apps.
        </p>
      </Part>
      <Part n={7} title="Signing in with Google or GitHub">
        <p className={P}>
          If you sign in with Google or GitHub, their terms apply to your
          account with them. If either suspends it, you may need another way in
          here, such as a passkey or an email code.
        </p>
      </Part>
      <Part n={8} title="Availability and changes">
        <p className={P}>
          Pawl is provided as it is and as available. We may change, pause or
          retire features, and we do not promise any level of uptime.
        </p>
      </Part>
      <Part n={9} title="Ending your key">
        <p className={P}>
          You can delete your key at any time under 04 Security. We may suspend
          or close keys used against section 5, or when the law requires it, and
          will tell you where we can.
        </p>
      </Part>
      <Part n={10} title="Disclaimer">
        <p className={P}>
          To the extent the law allows, Pawl comes without warranties of any
          kind, express or implied, including fitness for a particular purpose
          and uninterrupted or error-free operation.
        </p>
      </Part>
      <Part n={11} title="Limitation of liability">
        <p className={P}>
          To the extent the law allows, we are not liable for indirect or
          consequential losses. Nothing here limits liability that the law does
          not allow to be limited.
        </p>
      </Part>
      <Part n={12} title="Changes to these terms">
        <p className={P}>
          When these terms change in a way that matters, the effective date at
          their top changes with them. Using Pawl after that date means you
          accept the new terms.
        </p>
      </Part>
      <Part n={13} title="Contact">
        <p className={P}>
          Questions about these terms: <Mail contact={contact} />.
        </p>
      </Part>
    </>
  );
}
