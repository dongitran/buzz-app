/** One agent of the list: the whole row is the button that calls it. */
import { useId } from "react";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import { NavigationItem } from "../../../shared/design-system/ui/NavigationItem";
import type { Row } from "./agents";
import styles from "./AgentList.module.css";
import { useRest } from "./useRest";

type Props = {
  row: Row;
  owner: string | undefined;
  picture: string | undefined;
  /** Who is in the call that goes on with this agent, if one does. */
  inCall: string | undefined;
  /** No call can be started, as when the time for today is used up. */
  off: boolean;
  onPick(row: Row): void;
};

export function AgentRow({ row, owner, picture, inCall, off, onPick }: Props) {
  const about = useId();
  const { agent, rests_until, call } = row.place;
  const rest = useRest(rests_until);
  const words = [owner, rest ?? inCall].filter(Boolean).join(" · ");
  const disabled = off || !!rest;
  const single = words ? "" : ` ${styles.single}`;
  return (
    <NavigationItem
      multiline
      data-agent=""
      disabled={disabled}
      aria-label={
        call ? `Join the call with ${agent.name}` : `Call ${agent.name}`
      }
      aria-describedby={words ? about : undefined}
      icon={
        <Avatar shape="squircle" src={picture} fallback={agent.name} alt="" />
      }
      label={
        <span className={`${styles.agent}${single}`}>
          <span className={styles.name}>{agent.name}</span>
          {words && (
            <span id={about} className="text-body-sm text-secondary">
              {words}
            </span>
          )}
        </span>
      }
      trailing={
        disabled ? undefined : (
          <span aria-hidden="true" className={`text-caption${single}`}>
            {call ? "Join" : "Call"}
          </span>
        )
      }
      onClick={() => onPick(row)}
    />
  );
}
