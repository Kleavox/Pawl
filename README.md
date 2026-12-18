# Pawl

Pawl is an [OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html)
provider and nothing else: one Cloudflare Worker, `pawl`, with one D1 database,
`pawl`, on one host, `https://pawl.<ROOT_DOMAIN>`. Other projects sign people in
through it as ordinary OpenID Connect clients. Pawl keeps no list of apps,
proxies nothing, and hands no identity header to anyone.

- **People** sign in with a passkey (offered first), an email code, Google,
  GitHub or a password. Whatever they use ends in the same session: 7 days
  idle, never past 30, kept in D1, so signing out takes effect on the next
  request. After an email-code or a password sign-in the page offers to add a
  passkey (once, then not for 30 days if declined), and Your key's Security
  section adds one at any time. Registration accepts ES256, EdDSA and RS256, and
  allows any authenticator, platform or roaming. RS256 (-257) is there so that
  Windows Hello, which may sign only with it, can register; it is verified with a
  software RSA authenticator, not yet on a real device.
- **Passwords never reach the Worker.** The browser derives a key with Argon2
  (Rust compiled to WebAssembly) and sends only a verifier made from it.
  Known-answer tests pin the derived key and the verifier for fixed inputs, so a
  dependency bump cannot change a password account's key.
- **Sensitive actions need the safety catch**: a passkey or an emailed code
  within the last 5 minutes. Deleting the account, setting or changing the
  password, adding or removing a passkey, signing out everywhere, and
  registering, changing or removing a client all ask for it. The Worker
  enforces it; the page only shows the prompt.
- **The owner** is the account promoted to `ADMIN`. Only an owner session
  registers clients. Nobody can delete another account or promote anyone
  through the API.
- **The interface** is one engineering drawing of a ratchet and its gear train:
  signing in turns the wheel a tooth per step, the train turns with it, and the
  camera moves over the drawing. The pawl follows the teeth like a cam follower:
  a backward pull stops at the nose. Signing in lifts the pawl and the
  wheel runs left by itself, a tooth a second; pressing it stops it and turns it
  by hand, either way; a tap on the pawl drops and locks it, and signing
  out drops it for good. That is drawing only: it changes no session. Detail D turns with the wheel and pawl, and
  View X shows the same parts from the side, moving with them. While Pawl asks for
  the safety catch, the pawl is down and a safety pin sits over it so that it
  cannot lift. On a phone (under 700 px wide or 500 px high) the drawing is a
  window over the card, or beside it when the phone is held flat; the privacy policy, the terms, the notes and the 404 take the whole screen. On a desktop `ZOOM OUT` steps back to the whole sheet: click any view
  to go to it, `ZOOM OUT` or Escape to come back, and
  `BACK TO SIGN-IN` or `BACK TO YOUR KEY` to carry on where you were. No pan or
  zoom is free. The privacy policy and the terms are its sheets 2 and 3: the
  sign-in and new-key cards say that making a key or signing in accepts them, a
  phone's key and consent cards end with a line that links to them, and every
  link to them opens in the same tab. React, Vite and Tailwind CSS v4, written once and prerendered.

## Connect an app

Pawl is a plain OpenID Connect provider. Point a library at the discovery
document and register a client; nothing else in this repository is meant for
an app to call.

```text
https://pawl.<ROOT_DOMAIN>/.well-known/openid-configuration
```

| Endpoint                                | Purpose                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /.well-known/openid-configuration` | Discovery                                                                      |
| `GET`, `POST /oauth/authorize`          | Authorization request; signs in and asks for consent when it must              |
| `POST /oauth/token`                     | Code for tokens; refresh for outside clients                                   |
| `GET`, `POST /oauth/userinfo`           | Claims for the access token's scopes                                           |
| `GET /oauth/jwks.json`                  | The public signing keys                                                        |
| `POST /oauth/revoke`                    | Revoke an access or refresh token, and with it the grant                       |
| `GET`, `POST /oauth/logout`             | RP-initiated logout (`end_session_endpoint`)                                   |
| `GET /.well-known/webfinger`            | Issuer discovery (RFC 7033)                                                    |
| `GET /privacy`, `GET /terms`            | The privacy policy and the terms of use, sheets 2 and 3 of the drawing         |
| `GET /notes/privacy`, `/notes/terms`    | `301` to `/privacy` and `/terms`                                               |
| `GET /.well-known/security.txt`         | The privacy contact (RFC 9116)                                                 |
| `GET /health`, `GET /ready`             | `{"service":"pawl",…}`; `/ready` also checks that every migrated table answers |

Everything under `/api/` is the sign-in page's own JSON and answers the page's
origin only. It is not an API for apps.

For an OAuth consent screen (Google, GitHub and the like) that asks for a privacy
policy and terms of service URL, give `https://pawl.<ROOT_DOMAIN>/privacy` and
`https://pawl.<ROOT_DOMAIN>/terms`.

### Register a client

The owner registers a client in **Your key → Registry** at
`https://pawl.<ROOT_DOMAIN>/key/registry` (after the safety catch), or with the
CLI:

```bash
pnpm pawl client register --name "Docs" --redirect-uri https://docs.example.com/auth/callback \
  --post-logout https://docs.example.com/ --backchannel https://docs.example.com/auth/backchannel \
  --homepage https://docs.example.com/ --trust first_party
```

The page asks the same questions as the CLI. A new app is seven steps: its name,
its trust, the return address (with any other return addresses on the same
host), **More** (the post-logout addresses and the back-channel logout address),
**Access** (the scopes, confidential or public, whether a passkey is required,
and the test-suite box), **Who** (who may sign in, below), and the secret. Every field after the first return
address is optional and defaults to what the CLI does without its flag. Editing
an app changes its name, the addresses, the scopes, who may sign in and the
passkey requirement, and shows its trust, its type and its PKCE setting
read-only. The list names each app's type, says `owner only` or `<n> listed`
when not everyone may sign in, `passkey` when one is required, and adds
`no PKCE until <D Mon>` while a test-suite client is inside its 7 days.

A confidential client's secret is shown once, as the client is made. Pawl keeps
only its SHA-256, so a lost secret means registering a new client. While the
secret is on the page, the browser asks before you reload, close or leave it. It
does not ask when you open another section of Your key, and the secret is gone
then too. A client has:

| Field                       | Rule                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| id                          | 12 random characters (`a-z`, `2-7`); the CLI's `--id` takes a lowercase slug instead                        |
| name                        | 1–64 characters; shown on the consent page                                                                  |
| homepage                    | optional; `https://`, or `http://` on `localhost` and `127.0.0.1` (`--homepage`)                            |
| redirect addresses          | at least one; `https://`, or `http://` on `localhost` and `127.0.0.1`; matched exactly, as the whole string |
| post-logout addresses       | the same rules; where `/oauth/logout` may send a person back to, matched exactly                            |
| back-channel logout address | optional; `https://`, or `http://localhost` (the CLI also takes `http://127.0.0.1`)                         |
| confidential or public      | confidential has a secret; public (`--public`) has none and relies on PKCE alone                            |
| trust                       | `first_party` or `outside`, below                                                                           |
| scopes                      | `openid` (required), `email`, `profile`; default all three                                                  |
| test suite                  | optional; outside and confidential only; no PKCE for 7 days (`--test-suite`), below                         |
| who may sign in             | everyone (the default), the owner, or a list (`--allow`, `--allow-email`), below                            |
| passkey                     | optional; the app lets a key in only with its passkey (`--require-passkey`), below                          |

No address may carry a `#` part, a wildcard, sign-in details, or a dot after
the host. All redirect addresses share one host, which becomes the client's
**sector** (the port is not part of it). A client's trust, its type, its sector
and its test-suite mark never change, because they decide how its subjects are
made and whether PKCE may be skipped; register a new client instead. Who may sign
in and the passkey requirement can change at any time. Deleting a client disables it and revokes its grants.

#### Who may sign in

A new client lets in anyone who has a Pawl key. A rule can narrow that:

| Rule     | Who gets in                                                                  | In the Registry   | With the CLI                                 |
| -------- | ---------------------------------------------------------------------------- | ----------------- | -------------------------------------------- |
| everyone | anyone with a Pawl key; also every client registered before there were rules | Everyone          | no flag, or `--allow everyone`               |
| owner    | only an `ADMIN` account                                                      | Only the owner    | `--allow owner`                              |
| listed   | only the addresses and domains on the client's list                          | Only these people | `--allow-email <entry>`, once for each entry |

```bash
pnpm pawl client register --name "Team notes" --redirect-uri https://notes.example.com/callback \
  --allow-email ana@example.com --allow-email @team.example.com
```

A list holds 1 to 50 entries. An entry is a whole address (`ana@example.com`) or
a domain (`@example.com`), which lets in everyone at exactly that domain and
nobody at its subdomains. Capitals do not matter. Only a verified address
matches. Write a domain with other than ASCII letters in its `xn--` form.

Pawl reads the account each time, so a change to it counts at once. It checks the rule when someone signs in to the app or
allows it on the consent page, and again when the app exchanges a code, uses a
refresh token or calls `userinfo`. Someone the rule does not let in sees a page
that says so, with **Use another key** and **Back to** the app, which returns
`error=access_denied`. The code or the refresh token is refused with
`invalid_grant`, and `userinfo` with `invalid_token`.

The CLI sets the rule only when it registers a client; change it later in the
Registry. Saving a narrower rule there revokes the grants and refresh tokens of
everyone it no longer lets in. It does not reach everything:

- The app's own session goes on until the app ends it.
- An access token already handed out stays valid for an app that checks it by its
  signature, for up to 10 minutes. `userinfo` refuses it at once.
- The app gets no back-channel logout for those people, not when the rule changes
  and not when they later sign out of Pawl, because their grant is gone.
- Google and GitHub can give Pawl an address whose domain is not written in
  ASCII. It never matches an `xn--` entry, so that person is kept out.

The CLI refuses a misspelt `--allow` flag (anything else that begins with
`--al`, such as `--allow=owner`) rather than register an app that is open to
everyone.

#### Require a passkey

An app can let a key in only with its passkey: tick **Require a passkey to sign in**
on the Access step, or register it with `--require-passkey`. A session counts when it was
last confirmed by a passkey, whether at sign-in, at a sign-in again or at the
safety catch; an email code, a password, Google or GitHub alone does not, and a
later email code at the safety catch replaces the passkey. Otherwise Pawl sends
the person to its sign-in page, which offers the passkey alone and names the app
(`prompt=none` gets `login_required`). Someone without a passkey signs in to
their key another way, adds one under Security, and opens the app again.

Pawl checks it where it checks who may sign in, except `userinfo`: at the sign-in
to the app, the consent page's Allow, the code exchange and the refresh (both
`invalid_grant`, the grant kept). The app's own session is the app's: turning the
requirement on does not end it. The CLI refuses a misspelt flag (anything else
that begins with `--req`, such as `--require-passkeys`).

### Ask for a sign-in

Authorization Code with PKCE, and no other flow: no implicit or hybrid, no
`plain` challenge, no dynamic registration, no `request` or `request_uri`
objects. The one exception is a test-suite client, below.

1. Send the browser to `/oauth/authorize` with `response_type=code`,
   `client_id`, `redirect_uri`, `scope` (it must contain `openid`), `state`,
   `nonce`, `code_challenge` and `code_challenge_method=S256`. Every parameter
   may appear once. The challenge is 43 base64url characters (a SHA-256).
2. An unknown client or a redirect address that is not an exact match is shown
   a page and never redirected to. Any other refusal comes back to the redirect
   address as `error` and `state`.
3. Every authorization response, success or error, carries `iss`
   (RFC 9207). Check it.
4. Exchange the `code` at `/oauth/token` within 60 seconds, once, with the same
   `redirect_uri` and the `code_verifier` (43–128 characters). A second use of
   a code revokes the grant.
5. Authenticate the client at the token endpoint with `client_secret_basic`
   (or `client_secret_post`); a public client sends only `client_id`.

Tokens live 10 minutes and are signed **RS256** (RSA 2048) once the signing key
ring has turned, **ES256** (P-256) while an older EC key still signs: a slot's
key type decides its algorithm, the token's header says which, and discovery
lists `["RS256", "ES256"]` always (static; the ES256 entry is harmless once the
last EC key has left the ring). The ID token's `aud` is the client id;
the access token (`typ` `at+jwt`) has `aud` as `[client_id, issuer]`. Verify
`iss`, `aud`, `exp` and `nonce`, with keys from `jwks_uri` chosen by `kid`.
`kid` is the key's RFC 7638 thumbprint. Keys are published before they sign
and kept after, so cache the key set by `kid` and refetch on an unknown one.
Pawl reads a token only when its `alg` matches its key's type (`RS256` with an
RSA key, `ES256` with a P-256 key); `none` and every other algorithm are
refused.

#### Test-suite clients

A conformance suite such as the OpenID Foundation's does not send PKCE in every
plan, and OpenID Connect does not require it. A client registered with
**Test suite client: no PKCE for 7 days** (`--test-suite`) may skip PKCE until
seven days after its registration. `nonce` is optional for every client. The
mark:

- exists only for an `outside`, confidential client; a first-party or public
  client cannot have it, and a registration that asks is refused;
- is set at registration and frozen: no change sets, extends or clears it, and
  the migration `0002_pkce_exempt.sql` leaves every earlier client without it;
- skips PKCE only when the request has neither `code_challenge` nor
  `code_challenge_method`; one of the two alone is `invalid_request`, and a
  request that carries a challenge is checked exactly like any client's;
- ends by itself: after the seven days an authorize request without PKCE is
  `invalid_request`, and a code made without PKCE and redeemed after them is
  `invalid_grant`;
- refuses a downgrade: a code made without PKCE is `invalid_grant` if the token
  request carries a `code_verifier` (RFC 9700 section 4.8.2).

Register a new pair for each run of a suite; do not reuse one past its week.

#### `prompt` and `max_age`

- `prompt=none` never shows a page: an answer, `login_required`,
  `consent_required`, or `access_denied` when the app is not open to the person
  who is signed in. It cannot be combined with another value.
- `prompt=login` and `max_age` ask for a fresh sign-in. `max_age=0` is
  `prompt=login`; a session older than `max_age` seconds signs in again. A
  silent request that needs one answers `login_required`.
- Every ID token carries `auth_time`. A client that sets `max_age` should check
  it.
- Other `prompt` values are ignored.

#### Scopes and claims

| Scope     | Claims                                                                |
| --------- | --------------------------------------------------------------------- |
| `openid`  | `sub`, `iss`, `aud`, `exp`, `iat`, `nonce`, `auth_time`, `sid`        |
| `email`   | `email` and `email_verified: true`, only when the address is verified |
| `profile` | `preferred_username`, when the person has set one                     |

`userinfo` answers `sub` and the `email` and `profile` claims the access
token's scopes allow.

#### Trust, first party or outside

|               | `first_party`                                                | `outside`                                                 |
| ------------- | ------------------------------------------------------------ | --------------------------------------------------------- |
| For           | apps the owner runs                                          | everything else (Cloudflare Access, another person's app) |
| Consent       | none: a live session answers with a 302 and no page          | asked once on the consent page; remembered as a grant     |
| `sub`         | the account id                                               | pairwise, below                                           |
| Refresh token | none; ask again, silently, with `prompt=none`                | yes, 30 days, rotated on use                              |
| Access token  | also carries `role` (`ADMIN` or `USER`) and the claims above | `sub`, `scope`, `client_id`; call `userinfo` for the rest |

Only an owner session or the CLI can make a client `first_party`.

A refresh token is tied to the session its code was made in. It stops working
when that session is revoked or reaches its end (30 days), when the person is
disabled, or when their sessions are invalidated (a password reset). Idle time
alone does not end it, and a refresh never lengthens the session. Using a
rotated-out refresh token again revokes the grant.

#### Pairwise `sub`

An outside client sees
`base64url(HMAC-SHA256(OIDC_SUB_SECRET, "<sector> <user id>"))`, so two hosts
cannot match the same person. Clients on one host share a subject. The secret is
frozen once Pawl is deployed: changing it gives every outside app a new
subject for every person.

### Letting go

- **RP-initiated logout.** Send the person to `end_session_endpoint` with
  `id_token_hint` (it may be expired, but must be one of Pawl's ID tokens for
  that client and belong to the current session), `client_id`,
  `post_logout_redirect_uri` (an exact registered address) and `state`. With a
  valid hint Pawl signs out at once and answers 302 to the registered address
  with `state` handed back, or shows a signed-out page when none is registered.
  Without one it asks first; the answer is a same-origin form `POST`, so a link
  or an image cannot sign anyone out. A cross-site `POST` is turned into the
  `GET`.
- **Back-channel logout.** Register a back-channel logout address and Pawl
  posts `logout_token=<jwt>` there (`typ` `logout+jwt`; `iss`, `aud`, `iat`,
  `exp` 120 seconds on, `jti`, `sub`, `sid`, `events`; never a `nonce`) for every
  session that ends: a sign-out, a device signed out, signing out everywhere, a
  password reset, deleting the account. Only clients that session signed in to,
  with a live grant, are told: not one whose grant was revoked, by the person, by
  the app or by a narrower rule on who may sign in. Each attempt has 5 seconds
  and one retry follows after 1 second; a redirect is not followed. A failure is
  written to `auth_events` as `backchannel_logout_failed`. `pawl admin disable`
  ends a person's sessions without sending any back-channel logout.
- **`sid`.** ID tokens and first-party access tokens name the session as
  `sid`, a value of its own for each client. Match it against the logout
  token's.
- **Manage account.** Link to `https://pawl.<ROOT_DOMAIN>/key/profile?client_id=<id>`
  and the page offers "Back to <app>". An id Pawl does not know shows nothing.

### Behind Cloudflare Access

Access's generic OpenID Connect login takes `client_secret_basic` and PKCE,
which is what Pawl serves, and reads Pawl's ID tokens (RS256, or ES256 until the
key ring has turned).

1. Register Access as an `outside` confidential client with your team name:
   `--redirect-uri https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`.
2. In Zero Trust → Settings → Authentication → Login methods, add **OpenID
   Connect** with the client id and secret, and the auth, token and certificate
   URLs from the discovery document. Turn **PKCE** on. Scopes are `openid`, `email` and `profile`,
   and the email claim is `email`.
3. Choose that login method in the app's Access application.

Pawl sends `email` only when the address is verified, so an unverified account
cannot satisfy a policy that names an address.

## Configuration

Names only; Pawl's repository never holds a value.

**Worker secrets** (Cloudflare holds them, and nothing can read one back):

| Name                                       | Made by `pawl deploy` | What it is                                                                                            |
| ------------------------------------------ | :-------------------: | ----------------------------------------------------------------------------------------------------- |
| `OIDC_KEY_A`, `OIDC_KEY_B`, `OIDC_KEY_C`   |          yes          | The signing key ring (below)                                                                          |
| `OIDC_SUB_SECRET`                          |          yes          | The pairwise key; frozen after the first deploy                                                       |
| `IP_HASH_SECRET`                           |          yes          | Keys the hashes of addresses, the re-authentication marker and the decoy salt; required in production |
| `RESEND_API_KEY`                           |          no           | Sends mail as `Pawl <no-reply@ROOT_DOMAIN>`                                                           |
| `TURNSTILE_SECRET_KEY`                     |          no           | The human check                                                                                       |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |          no           | Sign in with Google; its redirect address is `https://pawl.<ROOT_DOMAIN>/api/oauth/callback/google`   |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |          no           | Sign in with GitHub; its callback is `https://pawl.<ROOT_DOMAIN>/api/oauth/callback/github`           |

**What `pawl deploy` reads** from its environment: `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `ROOT_DOMAIN` (the bare domain, `example.com`),
`ADMIN_EMAIL`, and the six "no" secrets above under the same names.

**In GitHub** (Settings → Secrets and variables → Actions) the variable is
`ROOT_DOMAIN`; the secrets are `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`ADMIN_EMAIL`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_SITE_KEY` (the
public key the page is built with, as `VITE_TURNSTILE_SITE_KEY`), `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `OAUTH_GITHUB_CLIENT_ID` and `OAUTH_GITHUB_CLIENT_SECRET`
(GitHub does not allow a secret name that starts with `GITHUB_`; the workflow
maps them).

The deploy's API token needs Workers Scripts Edit, D1 Edit and Account Settings
Read, and on the domain's zone Zone Read, Workers Routes Edit and DNS Edit. The
deploy touches D1, the Worker, its secrets and its custom domain, and never KV.
The reset (below) also deletes the old design's KV namespace, which needs
Workers KV Storage Edit: run the reset under `wrangler login`, whose default
scopes cover D1 and Workers KV Storage, or give the token that permission for
that one run.

The page bakes the issuer in at build time from `ROOT_DOMAIN`, so build with it
set (the deploy job does). The privacy policy and the terms name
`privacy@<ROOT_DOMAIN>` as the contact address, so route that address to a
mailbox you read before publishing.

Settings in `wrangler.jsonc` are for local development. Production's are
rendered at deploy from `ROOT_DOMAIN`.

## Deploy

`Validate` runs on every push and pull request. On `main` only, when it passes,
its `deploy` job ships the Worker, and **Run workflow** on `Validate` does the
same by hand. The job runs `pnpm pawl deploy`, which:

1. refuses, before it touches Cloudflare, when `apps/key/dist` is missing, was
   not built for `https://pawl.<ROOT_DOMAIN>`, or still carries the Turnstile
   development fallback (the page was built without `VITE_TURNSTILE_SITE_KEY`);
2. finds the D1 database `pawl`, creating it when missing, in `apac` (a D1
   location is fixed at creation; without a hint it follows the runner to the
   US). No id is stored anywhere but Cloudflare;
3. renders the Worker's config from `ROOT_DOMAIN` and applies the D1 migrations
   (`worker/migrations/0001_schema.sql`, `0002_pkce_exempt.sql`, then
   `0003_require_passkey.sql`);
4. seeds `settings.signing_slot` with `A`, and makes each of `OIDC_KEY_A`,
   `OIDC_KEY_B`, `OIDC_KEY_C`, `OIDC_SUB_SECRET` and `IP_HASH_SECRET` the Worker
   does not already hold. They go straight into the Worker's secrets and are
   never printed; a later deploy keeps them. It refuses to deploy when any
   other secret in the table above is neither sent nor held;
5. deploys with `pawl.<ROOT_DOMAIN>` attached as the only domain;
6. promotes the account in `ADMIN_EMAIL` to the owner once it exists and its
   address is verified: sign up with that address after the first deploy,
   verify it, then deploy again (or run `pnpm admin:promote`). An unverified
   account is never promoted.

Then the job runs `pnpm health:check`, which reads `/health`, `/ready` and
`/api/oauth/providers` on `https://pawl.<ROOT_DOMAIN>` (it needs `ROOT_DOMAIN`;
`HEALTH_ORIGIN`, `HEALTH_ATTEMPTS` and `HEALTH_DELAY_MS` override its defaults
of one attempt and 15 seconds between attempts). The job sets 8 attempts,
because a new custom domain can take a minute or more to answer. When
Cloudflare challenges the runner instead of letting it through (`cf-mitigated:
challenge`), Pawl was never reached: the job passes with the warning `Pawl was
not checked`, and you run `ROOT_DOMAIN=<ROOT_DOMAIN> pnpm health:check` from your
own computer. Any other wrong answer still fails the job.

To deploy from a workstation instead, set the variables above (`CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `ROOT_DOMAIN`, `ADMIN_EMAIL` and the six "no" secrets;
the command names every one that is missing), run `pnpm build` with
`ROOT_DOMAIN` and `VITE_TURNSTILE_SITE_KEY` set (the deploy refuses a build made
without them; `pnpm check` and `pnpm e2e` leave exactly such a build behind),
then run `pnpm pawl deploy`.

Deleting the `pawl` Worker deletes its secrets. The next deploy makes new
ones, and with a new `OIDC_SUB_SECRET` every outside app sees every person as
someone new.

### Signing keys

Worker secrets cannot be read back, so the keys are a ring of three slots and
D1's `settings.signing_slot` names the one that signs. The next slot is already
published in the JWKS before it signs, and the previous one stays published.

`pnpm pawl keys rotate` writes a fresh key into the previous slot (over stdin,
never printed) and then moves the pointer one slot on. It refuses to rotate
again within 24 hours, and when the next slot holds no key. `pnpm pawl keys
placed` starts the same 24-hour rest after a key was put in the next slot by
hand.

A slot's secret is a PKCS#8 key, and its type is its algorithm: an **RSA 2048**
key signs `RS256`, an EC P-256 key `ES256`. Every key Pawl makes (`keygen`,
`deploy`, `keys rotate`) is RSA. A ring made before RS256 holds three EC keys,
and the ring turns to RSA by the rotation that already exists, with no new
secret name. Tokens signed by an EC key stay valid for as long as that key is in
the ring, and the JWKS publishes an EC and an RSA key side by side. After the
deploy that carries RS256:

1. `pnpm pawl keys rotate` writes an RSA key over the previous slot (the key
   there no longer signs but is still published, and is replaced) and moves the
   pointer. The signer is still an EC key; the RSA key is now published, before
   it signs.
2. Wait 24 hours or more, then `pnpm pawl keys rotate` again. Before you do,
   confirm that every registered app accepts `RS256`: after the first rotation
   the RSA key is already in the JWKS, and the CLI can no longer make an EC key,
   so there is no easy way back. An RSA key signs from here: tokens are `RS256`.
3. Later, a third rotation replaces the last EC key and the ring is all RSA.

Discovery lists `["RS256", "ES256"]` throughout and after. The owner runs these
steps.

`pnpm pawl client register` writes the `pkce_exempt_until`, `access`,
`allowed_emails` and `require_passkey` columns, so run it against production only
after the deploy that applies migration `0003`; an earlier run fails because the
column is missing.
Clients registered before that deploy stay open to everyone until you change them
in the Registry.

### Reset

A reset starts Pawl over: every account, client, grant and session is gone and
every key and secret is new. Nothing is exported. It is irreversible and it is
the owner's call. Pawl moved to `pawl.<ROOT_DOMAIN>` this way in December 2026:
the merge of pull request 1 to `main` deployed it, and that deploy job created
D1 `pawl` and made the five secrets in the CI runner, the owner's choice over
placing them by hand. The steps below place them by hand, which is how to do
the next reset when no runner should ever hold a key. Do not merge a change
that needs a reset to `main` before it: the deploy would run the new migration
against the old database and fail.

1. **Delete the old secrets, then place the new ones.** List them with
   `pnpm exec wrangler secret list --name pawl`, then
   `pnpm exec wrangler secret delete <NAME> --name pawl` for every one Pawl
   makes (`OIDC_KEY_A`, `OIDC_KEY_B`, `OIDC_KEY_C`, `OIDC_SUB_SECRET`,
   `IP_HASH_SECRET`) and any the older design left (`OIDC_SIGNING_KEY`,
   `OIDC_PREVIOUS_SIGNING_KEY`, `OIDC_CLIENT_SECRET`). Then make all five new
   ones yourself, so the deploy generates no signing key. Run `pnpm pawl keygen` three times: the three printed
   signing keys are `OIDC_KEY_A`, `OIDC_KEY_B` and `OIDC_KEY_C`, the first run's
   `OIDC_SUB_SECRET` is `OIDC_SUB_SECRET`, and the second's is the value of
   `IP_HASH_SECRET`. Put each with
   `pnpm exec wrangler secret put <NAME> --name pawl` and clear the terminal.
   `pnpm exec wrangler secret list --name pawl` prints names only: confirm that
   all five are listed before step 3.
2. **Delete the data.** First settle which credentials you will use for both
   deletes, before anything is deleted. `wrangler login` can do both; an API
   token needs D1 Edit and Workers KV Storage Edit (see the API token above).
   Check that `pnpm exec wrangler d1 list` and
   `pnpm exec wrangler kv namespace list` answer under them. Then delete the old
   design's KV namespace `pawl`, when the list shows one, with
   `pnpm exec wrangler kv namespace delete --namespace-id <id>`, and the
   database last: `pnpm exec wrangler d1 delete pawl`. The database goes last
   on purpose: nothing after it needs more than the deploy's own permissions, so
   nothing can fail half-way once it is gone. Cloudflare may refuse a delete
   because the live Worker still binds the namespace or the database. The KV
   delete comes first, so a refusal there changes nothing: the old site keeps
   running and the database is untouched. Stop at the first failure and report
   Cloudflare's message; do not retry. To go on, remove the Worker's KV and D1
   bindings in the dashboard (Workers & Pages → `pawl` → Settings → Bindings),
   then start step 2 again from the top with a fresh go-ahead.
3. **Build and deploy.** The deploy uploads `apps/key/dist` as it is, and the
   last `pnpm check` or `pnpm e2e` left a local build there (issuer
   `http://localhost:8787`, no Turnstile site key), which the deploy refuses.
   Build for production first, with the real site key:
   `ROOT_DOMAIN=<ROOT_DOMAIN> VITE_TURNSTILE_SITE_KEY=<site key> pnpm build`.
   Then `pnpm pawl deploy`, with the settings from "Deploy" above. It
   recreates D1 in `apac`, applies the migrations, makes only the secrets still
   missing (none, after step 1) and attaches `pawl.<ROOT_DOMAIN>`. It must
   print `The Worker already held every secret Pawl makes; none was replaced.`
   If it prints `Made and stored the secrets the Worker did not hold:` with an
   `OIDC_KEY_` name in it, the deploy made a signing key you did not place:
   report it. Then run the health check with the retries CI uses, because a
   new custom domain can take a minute or more to answer:
   `HEALTH_ATTEMPTS=8 HEALTH_DELAY_MS=15000 ROOT_DOMAIN=<ROOT_DOMAIN> pnpm health:check`.
   Wrangler's custom-domain publish replaces the Worker's
   earlier domains, so the apex, `www.` and `paw.` lose their origin; open the
   Worker's Domains & Routes afterwards and confirm that only `pawl.` is listed.
   Nothing redirects from `paw.`.
4. **Sign up** at `https://pawl.<ROOT_DOMAIN>` with `ADMIN_EMAIL`, verify the
   address, and deploy again or run `pnpm admin:promote -- --email <address>`.
5. **Register each app again** under Your key → Registry or with
   `pawl client register`: every client id is new, and so is every secret.

The GitHub variable `ESTATE_MANIFEST` belongs to the old design and can be
deleted. Cloudflare's JavaScript Detections script may be refused by the page's
Trusted Types policy; if the first load shows a violation in the console,
switch JavaScript Detections off for the host.

## The CLI

`pnpm pawl <command>` runs the Rust binary in `crates/cli` and finds the repo
from its own path. It talks to Cloudflare through Wrangler, so it needs
`wrangler login` (or `CLOUDFLARE_API_TOKEN`). It finds the D1 database `pawl` by
name. `--local` aims a command at the local database instead.

| Command                                                             | Does                                                                                                                                                                                    |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pawl deploy`                                                       | Provision, migrate, make the missing secrets, deploy, promote `ADMIN_EMAIL` (above)                                                                                                     |
| `pawl render --local [--out <dir>]`                                 | Write `.wrangler/local/pawl.json`, the local Worker config, with throwaway RSA keys made for that run                                                                                   |
| `pawl keygen`                                                       | Print a new `OIDC_KEY_A` (RSA 2048) and `OIDC_SUB_SECRET` and the key's `kid` to the terminal; clear it                                                                                 |
| `pawl keys rotate`                                                  | Move signing to the next slot with a fresh key (above)                                                                                                                                  |
| `pawl keys placed`                                                  | Start the 24-hour rest after a key was put in the next slot by hand                                                                                                                     |
| `pawl client register --name <name> --redirect-uri <uri> [...]`     | Register a client; `--id`, `--trust`, `--post-logout`, `--backchannel`, `--scope`, `--homepage`, `--public`, `--test-suite`, `--allow`, `--allow-email`, `--require-passkey`, `--local` |
| `pawl admin promote --email <address>`, `pawl admin promote --list` | Promote a verified account to the owner, or list the owners                                                                                                                             |
| `pawl admin disable <email>`, `pawl admin enable <email>`           | Stop or restore an account (below)                                                                                                                                                      |

`pnpm admin:client` and `pnpm admin:promote` are shortcuts for `client
register` and `admin promote`.

`admin disable` ends every session the account holds, makes every sign-in
method refuse it and stops refreshing its tokens, but it sends **no
back-channel logout**: apps that keep their own sessions are not told. Enabling
it again does not bring those sessions back, and the refresh tokens made in them
stay dead. The grants stand, so the person signs in again and no app asks for
consent a second time.

## Develop

### Requirements

- Node.js 26 or newer
- pnpm 12.29
- Rust stable with the `wasm32-unknown-unknown` target
- `wasm-pack` 0.15
- Chromium through Playwright for the end-to-end suite

### Setup

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked --version 0.15.0
pnpm install
pnpm --filter @pawl/e2e e2e:install
```

### Run it locally

Everything is served from `http://localhost:8787`: the page, the provider and
the API. WebAuthn refuses an IP address as the relying party, so use
`localhost`, not `127.0.0.1`.

```bash
pnpm build
pnpm pawl render --local
pnpm exec wrangler d1 migrations apply DB --local --config worker/wrangler.jsonc
pnpm exec wrangler dev --config .wrangler/local/pawl.json --port 8787 --persist-to worker/.wrangler/state
```

`pawl render --local` is what gives the Worker signing keys; without them the
OpenID Connect endpoints cannot answer. **Restart `wrangler dev` after every
build**: it serves stale assets from `apps/key/dist` otherwise.

If your local database applied `0002_pkce_exempt.sql` while it still added only
one column, sign-ins to an app fail with a 500, because a migration is never
applied twice. `/ready` does not show it: it checks tables, not columns. Stop
`wrangler dev`, delete `worker/.wrangler/state`, and run the migration command
again. This starts the local database over, accounts and clients included.

Secrets the render does not carry (`RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`,
the Google and GitHub pairs) go in `.wrangler/local/.dev.vars`, next to the
rendered config, which Git ignores; copy `worker/.dev.vars.example` there as a
start, it lists the names.
The page's `VITE_TURNSTILE_SITE_KEY` goes in `apps/key/.env.local` before the
build (`apps/key/.env.example`). Without `RESEND_API_KEY` the Worker only logs
that it would have sent a message, so no code or link arrives; Google and
GitHub sign-in need their own pairs.

`--local` writes to the local database. The CLI's back-channel rule accepts
`http://localhost` and `http://127.0.0.1` as well as `https://`, with or without
it:

```bash
pnpm pawl client register --local --name "Local app" --redirect-uri http://127.0.0.1:3000/callback --backchannel http://127.0.0.1:3000/backchannel --public
```

### Layout

| Path                               | Contents                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `worker`                           | The Worker: `src/oidc` (the protocol), `src/routes`, `src/account`, `src/lib`, D1 migrations |
| `apps/key`                         | The page: sign-in, consent, your key, the drawing's motion and eggs; prerendered             |
| `packages/ui`                      | The drawing, its parts, the camera and the Worker's server-rendered pages                    |
| `packages/crypto`, `crates/crypto` | Argon2 key derivation in WebAssembly and the verifier hash                                   |
| `packages/protocol`                | Runtime-validated messages shared by the page and the Worker                                 |
| `crates/cli`                       | The `pawl` binary                                                                            |
| `tooling`                          | `e2e`, `health`, `lint`, `typescript`, `vite-config`                                         |

### Gates

| Command             | Purpose                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------- |
| `pnpm lint`         | Prettier, unused files and exports (knip), `lint:async`, `lint:patterns`, `lint:motion` |
| `pnpm typecheck`    | Type-check with TypeScript 7, the tooling configs included                              |
| `pnpm test`         | Unit tests of every package, then the Rust tests                                        |
| `pnpm build`        | Build the WebAssembly, the protocol, the page and the Worker                            |
| `pnpm native:check` | `cargo fmt --check` and `cargo test --workspace --locked`                               |
| `pnpm check`        | `lint`, `typecheck`, `test`, `build`, `native:check`                                    |
| `pnpm e2e`          | Build, render a local config, register fixture clients, then Playwright                 |
| `pnpm health:check` | Read the deployed health endpoints                                                      |
| `pnpm format`       | Format the repository with Prettier                                                     |

Run `pnpm check` and `pnpm e2e` for any change to authentication or the
protocol. `pnpm e2e` ends every `workerd` it finds, builds, migrates a fresh
local database, registers six fixture clients with `pawl client register
--local`, starts Pawl on `http://localhost:8787` and a fixture relying party on
`http://127.0.0.1:8790` (it records back-channel logout tokens and fakes Google
and GitHub), and runs the suite in Chromium with a virtual authenticator for
passkeys. It runs in one worker, because the helpers clear the whole local
database.

The favicon is `tooling/vite-config/favicon.svg`, the same drawing as the
header's mark. `icon-120.png`, `icon-192.png` and `icon-512.png` beside it are
rendered from it and stamped with its SHA-256; after changing the SVG, run `pnpm
--filter @pawl/e2e icons`, or a test fails. Those four files are the only static
files that another site may draw (`Cross-Origin-Resource-Policy: cross-origin`
in `apps/key/public/_headers`). The only other `cross-origin` answers are the
three public documents other sites must fetch: discovery, the JWKS and
WebFinger.

The pawl's lift follows the wheel's position through tables in
`packages/ui/src/world/cam.ts`, generated from the real wheel and pawl outlines
by `packages/ui/scripts/cam.mjs`. After changing a pawl or wheel shape in
`geometry.ts`, run `pnpm --filter @pawl/ui cam`, or a test fails because the
file is stale. View X's side view of the pawl and the spring is read in the same
way from `packages/ui/src/world/edge.ts`: after changing one of them, run
`pnpm --filter @pawl/ui edge` as well.

There is no ESLint: `typescript-eslint` throws against TypeScript 7
([typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940)).
`tooling/lint/unhandled-async.mjs` stands in for the one rule this repository
needed, and `tooling/lint/motion.mjs` holds the motion rules (no duration or
easing outside the token modules, nothing that repeats, no reduced-motion
branch). Replace the first with ESLint when TypeScript 7 is supported.

## Dependabot and the audits

`.github/dependabot.yml` opens grouped pull requests every Monday for npm
(pnpm), Cargo and GitHub Actions: one group of security updates, one of minor
and patch updates, one of majors, and a single group for the actions. Turn on
Dependabot alerts and security updates under Settings → Code security.

`.github/workflows/audit.yml` runs `pnpm audit --audit-level high` and
`cargo audit` on every push, on pull requests and weekly. It does not gate the
deploy; read it. CI pins every action to a commit SHA and Cargo builds with
`--locked`.

## Security invariants

- Passwords never cross the browser-to-Worker boundary, and neither does the key
  the browser derives from one; only a verifier made from it does.
- Every token, code, challenge and session id is stored hashed, never as the
  value.
- Codes are single use and last 60 seconds; a replay revokes the grant.
- Client secrets are stored hashed and compared in constant time.
- The signing keys are made by the deploy, live only as the Worker's secrets,
  are imported non-extractable and never printed.
- Sign-in is counted at the edge by rate-limit bindings (`AUTHORIZE_RATE_LIMIT`,
  `TOKEN_RATE_LIMIT`, `SIGNIN_RATE_LIMIT`, `SIGNIN_TRY_LIMIT`,
  `SIGNIN_FAILURE_LIMIT`); an unknown browser that tries or fails too often
  passes the human check first. A browser that signed an address in before is
  counted by its IP only, so others using up that address's tries do not hold
  its owner out.
- A Google or GitHub sign-in brings only an address the provider has verified:
  for GitHub the public one if verified, else the verified primary.
- No admin account-deletion or role-promotion endpoint exists.
- Every Pawl answer carries HSTS (without `includeSubDomains`), `nosniff`,
  `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`,
  `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` (`same-origin`,
  except the favicon, its three PNGs and the three public documents (discovery,
  the JWKS and WebFinger), which are `cross-origin`), a
  `frame-ancestors 'none'` policy, and `X-Clacks-Overhead`. Pages that carry a
  policy get a fresh nonce; scripts are allowed by hash, and the page requires
  Trusted Types.
