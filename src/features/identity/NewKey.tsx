import { type ReactNode, useState } from "react";
import { Button } from "../../shared/design-system/ui/Button";
import { Checkbox } from "../../shared/design-system/ui/Checkbox";
import styles from "./IdentitySetup.module.css";
import { OnboardingScreen } from "./OnboardingScreen";
import { PrivateKey } from "./PrivateKey";
import type { Identity } from "./service";

/** A key this browser just made. Nothing else holds a copy, so the web build
 * asks the person to save one before going on. */
export function NewKey({
  identity,
  next,
  onDone,
}: {
  identity: Identity;
  /** What first run does next, shown above the action. */
  next?: ReactNode;
  onDone(): void;
}) {
  const [seen, setSeen] = useState(false);
  const [kept, setKept] = useState(false);
  return (
    <OnboardingScreen
      labelledBy="welcome-title"
      next={next}
      intro={
        <div className={styles.importContent}>
          <h1
            id="welcome-title"
            tabIndex={-1}
            className="text-heading text-standard"
          >
            Save your private key
          </h1>
          <p className="text-body text-subtle">
            This key is your Buzz identity. It is kept in this browser only, so
            clearing the browser’s data removes it. Save a copy to sign in
            again, here or on another device.
          </p>
          <div className={styles.importForm}>
            <PrivateKey
              identity={identity}
              onInteraction={() => setSeen(true)}
            />
            <Checkbox
              label="I have my key"
              checked={kept}
              disabled={!seen}
              onCheckedChange={setKept}
            />
          </div>
        </div>
      }
    >
      <Button size="lg" variant="prominent" disabled={!kept} onClick={onDone}>
        Continue
      </Button>
    </OnboardingScreen>
  );
}
