import type { ReactNode } from "react";

import type { PassView } from "../flow";

import { SignedIn } from "./Account";
import { AwayStep } from "./Away";
import { CatchStep } from "./Catch";
import { Frame, usePass } from "./context";
import { CodeStep, EmailStep } from "./EmailCode";
import { EngagedStep } from "./Engaged";
import { LockedStep } from "./Locked";
import { Methods } from "./Methods";
import { OfferStep } from "./Offer";
import { PasskeyOffStep, PasskeyStep } from "./Passkey";
import { Eyebrow, Loader } from "./panel";
import { ForgotStep, PasswordStep } from "./Password";
import { RegisterKeyStep, RegisterStep, SentStep } from "./Register";
import { GoneStep, ReleasedStep } from "./Released";
import { ChallengeStep, LinkStep, ResetStep, VerifyStep } from "./Results";
import { SlippedStep } from "./Slipped";
import { WaitingStep } from "./Waiting";
import { useCanSetPassword, WelcomeKeyStep, WelcomeStep } from "./Welcome";

const GONE: ReadonlySet<PassView> = new Set<PassView>([
  "engaged",
  "slipped",
  "released",
  "gone",
]);

export function Loading(): ReactNode {
  return (
    <Frame name="loading" label="Reading your key">
      <Eyebrow>Reading your key</Eyebrow>
      <Loader />
    </Frame>
  );
}

export function SignInScreens(): ReactNode {
  const pass = usePass();
  const canSetPassword = useCanSetPassword(
    pass.user !== null && !pass.user.username,
  );
  return (
    <>
      <Methods />
      <EmailStep />
      <CodeStep />
      <LockedStep />
      <PasskeyStep />
      <PasskeyOffStep />
      <AwayStep />
      <EngagedStep />
      <ReleasedStep />
      <GoneStep />
      <PasswordStep />
      <ForgotStep />
      <RegisterStep />
      <RegisterKeyStep />
      <WaitingStep />
      <SentStep />
      <WelcomeStep canSetPassword={canSetPassword} />
      <WelcomeKeyStep />
      <VerifyStep />
      <ResetStep />
      <LinkStep />
      <ChallengeStep />
    </>
  );
}

export function KeyScreens(): ReactNode {
  const pass = usePass();
  return (
    <>
      <OfferStep />
      <CatchStep />
      <SlippedStep />
      {pass.user?.username && !GONE.has(pass.state.view) ? (
        <SignedIn user={pass.user} />
      ) : null}
    </>
  );
}
