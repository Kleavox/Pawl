import { ApiError } from "../api";
import { api, redirectToFreshChallenge } from "../helpers";
import { begin, done, failed, type Pass } from "./context";

export async function sendResetLink(pass: Pass, email: string): Promise<void> {
  if (pass.state.busy) return;
  begin(pass);
  try {
    await api("/api/password/forgot", { email });
    done(pass, `We sent a reset link to ${email}. It lasts 15 minutes.`);
  } catch (cause) {
    if (cause instanceof ApiError && cause.code === "challenge_failed") {
      redirectToFreshChallenge();
      return;
    }
    failed(pass, cause);
  }
}
