/** The one place of the window that says who is called and what they do. */
import type { ReactNode } from "react";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import styles from "./Call.module.css";

/** How the ring around the picture moves: still while the agent listens,
 * turning while it thinks, beating while it speaks. */
export type Ring = "listening" | "thinking" | "speaking";

export function CallHeader({
  name,
  picture,
  status,
  quiet,
  ring,
  children,
}: {
  name: string;
  picture: string | undefined;
  /** What the agent does, while a call is on. */
  status?: string;
  /** The microphone is open: a screen reader must not talk into it. */
  quiet?: boolean;
  ring?: Ring;
  children?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <span className={styles.ring} data-ring={ring}>
        <Avatar
          size="xlarge"
          shape="squircle"
          src={picture}
          fallback={name}
          alt=""
        />
      </span>
      <div className={styles.title}>
        <h2 className="text-label">{name}</h2>
        {status && (
          <p
            role="status"
            aria-live={quiet ? "off" : undefined}
            className="text-body text-secondary"
          >
            {status}
          </p>
        )}
      </div>
      {children}
    </header>
  );
}
