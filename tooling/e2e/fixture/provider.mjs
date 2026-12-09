import worker from "../../../worker/src/index.ts";

const OUTBOUND = {
  "https://oauth2.googleapis.com/token": "/google/token",
  "https://openidconnect.googleapis.com/v1/userinfo": "/google/userinfo",
  "https://github.com/login/oauth/access_token": "/github/token",
  "https://api.github.com/user": "/github/user",
  "https://api.github.com/user/emails": "/github/emails",
};

let installed = false;

function install(fakes) {
  if (installed) return;
  installed = true;
  const real = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    const path = OUTBOUND[address];
    return path === undefined
      ? real(input, init)
      : real(`${fakes}/fake${path}`, init);
  };
}

export default {
  fetch(request, env, context) {
    install(env.FIXTURE_ORIGIN);
    return worker.fetch(request, env, context);
  },
};
