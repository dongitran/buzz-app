import {
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useMemberCounts } from "../../features/channels/useChannelDirectory";
import type { RelaySession } from "../../features/relay/session";
import { Button } from "../../shared/design-system/ui/Button";
import { Dialog } from "../../shared/design-system/ui/Dialog";
import { SearchField } from "../../shared/design-system/ui/SearchField";
import { BrowseChannelRow } from "./BrowseChannelRow";
import styles from "./BrowseChannels.module.css";
import { useBrowseJoin, useOpenDirectory } from "./useBrowseChannels";

/** A larger community narrows the list by typing. */
const SHOWN = 100;

type ListProps = {
  session: RelaySession;
  /** Shows the channel, as choosing it in the sidebar would. */
  onOpen(channelId: string): void;
};

function useDirectoryRows({ session }: ListProps, query: string) {
  const directory = useOpenDirectory(session.channels);
  const list = useSyncExternalStore(
    session.channels.subscribeList,
    session.channels.list,
  );
  const joined = useMemo(
    () =>
      new Set(
        list.channels.filter((item) => !item.readOnly).map((item) => item.id),
      ),
    [list],
  );
  const needle = query.trim().toLowerCase().replace(/^#/, "");
  const matches = useMemo(
    () =>
      directory.entries
        .filter(
          (channel) =>
            !channel.archived &&
            (channel.channelType === "stream" ||
              channel.channelType === "forum") &&
            `${channel.name}\n${channel.description ?? ""}`
              .toLowerCase()
              .includes(needle),
        )
        // Channels still to join come first: they are why one browses.
        .sort(
          (a, b) =>
            Number(joined.has(a.id)) - Number(joined.has(b.id)) ||
            a.name.localeCompare(b.name),
        ),
    [directory.entries, needle, joined],
  );
  return { directory, joined, matches };
}

function ReadError({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div role="alert" className={styles.status}>
      <p>Couldn’t read the channel list. {message}</p>
      <Button size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** What the list itself cannot say: still reading, cut short, or empty. */
function ListStatus({
  directory,
  found,
}: {
  directory: ReturnType<typeof useOpenDirectory>;
  found: number;
}) {
  const note = directory.loading
    ? "Loading channels…"
    : found > SHOWN
      ? `Showing ${SHOWN} of ${found}. Search to narrow them down.`
      : directory.partial
        ? "Some channels may be missing."
        : !found && directory.error === undefined
          ? "No channels match."
          : "";
  return (
    <p className={`text-caption ${styles.subtle}`} role="status">
      {note}
    </p>
  );
}

/** The rows on screen, with their member counts and the viewer's join. */
function useChannelList(props: ListProps, query: string) {
  const { directory, joined, matches } = useDirectoryRows(props, query);
  const shown = useMemo(() => matches.slice(0, SHOWN), [matches]);
  const { counts, show } = useMemberCounts(props.session.channels);
  useEffect(() => show(shown.map((channel) => channel.id)), [show, shown]);
  const join = useBrowseJoin(
    props.session.channelLifecycle,
    joined,
    props.onOpen,
  );
  return { directory, joined, matches, shown, counts, join };
}

function ChannelList(
  props: ListProps & { search: RefObject<HTMLElement | null> },
) {
  const [query, setQuery] = useState("");
  const { directory, joined, matches, shown, counts, join } = useChannelList(
    props,
    query,
  );
  return (
    <div className={styles.body}>
      <SearchField
        inputRef={props.search}
        label="Search channels"
        placeholder="Search by name or description"
        value={query}
        onValueChange={setQuery}
      />
      {directory.error !== undefined && (
        <ReadError message={directory.error} onRetry={directory.retry} />
      )}
      <ul className={styles.list} aria-label="Channels">
        {shown.map((channel) => (
          <BrowseChannelRow
            key={channel.id}
            channel={channel}
            members={counts.get(channel.id)}
            joined={joined.has(channel.id)}
            state={join.channelId === channel.id ? join.state : undefined}
            busy={
              join.channelId !== channel.id && join.state.status === "pending"
            }
            onOpen={() => props.onOpen(channel.id)}
            onJoin={join.available ? () => join.join(channel.id) : undefined}
          />
        ))}
      </ul>
      <ListStatus directory={directory} found={matches.length} />
    </div>
  );
}

export function BrowseChannelsDialog({
  open,
  onOpenChange,
  finalFocus,
  ...list
}: ListProps & {
  open: boolean;
  onOpenChange(open: boolean): void;
  finalFocus: RefObject<HTMLButtonElement | null>;
}) {
  const search = useRef<HTMLElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Browse channels"
      description="Public channels in this community."
      size="medium"
      height="stable"
      bodyLayout="flex"
      dismissOnOutsideClick
      initialFocus={search}
      finalFocus={finalFocus}
    >
      <ChannelList {...list} search={search} />
    </Dialog>
  );
}
