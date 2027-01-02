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
  /** What the agent is good at, in its own words. */
  about: string | undefined;
  /** Who is in the call that goes on with this agent, if one does. */
  inCall: string | undefined;
  /** No call can be started, as when the time for today is used up. */
  off: boolean;
  onPick(row: Row): void;
};

export function AgentRow(props: Props) {
  const { row, owner, picture, about, inCall, off, onPick } = props;
  const described = useId();
  const { agent, rests_until, call } = row.place;
  const rest = useRest(rests_until);
  const words = [owner, rest ?? inCall].filter(Boolean).join(" · ");
  const disabled = off || !!rest;
  const said = !!(about || words);
  const single = said ? "" : ` ${styles.single}`;
  return (
    <NavigationItem
      multiline
      data-agent=""
      disabled={disabled}
      aria-label={
        call ? `Join the call with ${agent.name}` : `Call ${agent.name}`
      }
      aria-describedby={said ? described : undefined}
      icon={
        <Avatar shape="squircle" src={picture} fallback={agent.name} alt="" />
      }
      label={
        <span className={`${styles.agent}${single}`}>
          <span className={styles.name}>{agent.name}</span>
          {said && (
            <span id={described} className={`${styles.said} text-secondary`}>
              {about && (
                <span className={`${styles.about} text-body-sm`}>{about}</span>
              )}
              {words && <span className="text-body-sm">{words}</span>}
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
