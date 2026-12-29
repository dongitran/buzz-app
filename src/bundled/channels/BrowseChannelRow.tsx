import type { JoinState } from "../../features/relay/channel-join";
import { HashIcon } from "../../shared/design-system/icons";
import { Button } from "../../shared/design-system/ui/Button";
import styles from "./BrowseChannels.module.css";

function joinNote(state: JoinState) {
  if (state.status === "requested") return "Join requested";
  if (state.status !== "failed") return undefined;
  return state.unconfirmed
    ? "Join may have taken effect, but it is not confirmed yet. Try again to check."
    : (state.error ?? "Couldn’t join this channel.");
}

type RowAction = {
  joined: boolean;
  /** This row's join, when the viewer asked for it. */
  state: JoinState | undefined;
  /** Another row's join is running. */
  busy: boolean;
  onOpen(): void;
  /** Absent where the relay offers no join. */
  onJoin?: (() => void) | undefined;
};

function RowButton({
  name,
  joined,
  state,
  busy,
  onOpen,
  onJoin,
}: RowAction & { name: string }) {
  if (joined)
    return (
      <Button size="sm" variant="ghost" onClick={onOpen}>
        Open
      </Button>
    );
  if (!onJoin) return null;
  return (
    <Button
      size="sm"
      aria-label={`Join ${name}`}
      loading={state?.status === "pending"}
      disabled={busy || state?.status === "requested"}
      onClick={onJoin}
    >
      Join
    </Button>
  );
}

export function BrowseChannelRow({
  channel,
  members,
  ...action
}: RowAction & {
  channel: { name: string; description?: string | undefined };
  members: number | undefined;
}) {
  const { state, onOpen } = action;
  const note = state && joinNote(state);
  const count =
    members === undefined
      ? undefined
      : `${members} ${members === 1 ? "member" : "members"}`;
  return (
    <li className={styles.row}>
      {/* Opening without joining shows the channel read-only. */}
      <button type="button" className={styles.about} onClick={onOpen}>
        <HashIcon size={16} aria-hidden="true" />
        <span className={styles.text}>
          <span className={`text-label-sm ${styles.name}`}>{channel.name}</span>
          <span className={`text-caption ${styles.subtle}`}>
            {[count, channel.description].filter(Boolean).join(" · ")}
          </span>
        </span>
      </button>
      <RowButton name={channel.name} {...action} />
      {note && (
        <p
          className={`text-caption ${state?.status === "failed" ? "text-danger" : "text-subtle"} ${styles.note}`}
          role="alert"
        >
          {note}
        </p>
      )}
    </li>
  );
}
