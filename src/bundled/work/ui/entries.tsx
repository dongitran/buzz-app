import type { ComponentProps } from "react";
import type { PageProps } from "../../../features/pages/service";
import type { PanelProps } from "../../../features/panels/service";
import type { RelaySnapshot } from "../../../features/relay/service";
import { ListChecksIcon } from "../../../shared/design-system/icons/index";
import { EmptyState } from "../../../shared/design-system/ui/EmptyState";
import { FullPageSurface } from "../../../shared/design-system/ui/FullPageSurface";
import { LoadingRegion } from "../../../shared/design-system/ui/LoadingRegion";
import { parseWorkLink } from "../model/link";
import { useTaskActions } from "./actions";
import { ChannelTasks } from "./ChannelTasks";
import { type Hosted, openThread, openWork, useRoute, useWork } from "./host";
import { PeopleSession } from "./people";
import { ActionDialog } from "./ReviewSend";
import { TaskPanel } from "./TaskPanel";
import styles from "./Work.module.css";
import { WorkPage } from "./WorkPage";

// The page and panels Work adds to the app.

function Unavailable({ connection }: { connection: RelaySnapshot }) {
  if (connection.status === "connecting")
    return (
      <LoadingRegion pending label="Connecting…">
        {null}
      </LoadingRegion>
    );
  const ready = connection.status === "ready";
  return (
    <EmptyState
      icon={<ListChecksIcon size={24} aria-hidden="true" />}
      title={
        ready
          ? "Work isn't available in this community"
          : "Connect to a community to see tasks"
      }
      description={ready ? "Its relay can't keep tasks yet." : connection.error}
    />
  );
}

export function WorkEntry({ navigation, ...hosted }: PageProps & Hosted) {
  const { connection, session, controller } = useWork(hosted.relay);
  const route = useRoute(navigation);
  if (!session || !controller)
    return (
      <FullPageSurface aria-label="Work">
        <Unavailable connection={connection} />
      </FullPageSurface>
    );
  return (
    <PeopleSession value={session}>
      <WorkPage
        key={connection.scope}
        controller={controller}
        viewer={session.viewer ?? ""}
        route={route}
        onRoute={(next) => openWork(hosted, next)}
        onOpenThread={(channelId, root) => openThread(hosted, channelId, root)}
      />
    </PeopleSession>
  );
}

/** One task beside a conversation, opened from its link. */
export function TaskPanelEntry({ target, ...hosted }: PanelProps & Hosted) {
  const { connection, session, controller } = useWork(hosted.relay);
  if (!session || !controller) return <Unavailable connection={connection} />;
  const { channelId, taskId } = parseWorkLink(target) ?? {};
  if (!channelId || !taskId)
    return (
      <EmptyState
        icon={<ListChecksIcon size={24} aria-hidden="true" />}
        title="Task not found"
      />
    );
  return (
    <PeopleSession value={session}>
      <StandaloneTask
        key={taskId}
        controller={controller}
        viewer={session.viewer ?? ""}
        channelId={channelId}
        taskId={taskId}
        onOpenThread={(channel, root) => openThread(hosted, channel, root)}
      />
    </PeopleSession>
  );
}

function StandaloneTask(
  props: Omit<ComponentProps<typeof TaskPanel>, "actions">,
) {
  const actions = useTaskActions(props.controller);
  return (
    <div className={styles.fill}>
      <TaskPanel {...props} actions={actions} />
      <ActionDialog question={actions.question} />
    </div>
  );
}

export function ChannelTasksEntry({
  target,
  channelContext,
  ...hosted
}: PanelProps & Hosted) {
  const { connection, session, controller } = useWork(hosted.relay);
  const channelId = channelContext?.channelId ?? target;
  if (!session || !controller) return <Unavailable connection={connection} />;
  return (
    <PeopleSession value={session}>
      <ChannelTasks
        key={`${connection.scope}:${channelId}`}
        controller={controller}
        viewer={session.viewer ?? ""}
        channelId={channelId}
        onOpenThread={(channel, root) => openThread(hosted, channel, root)}
      />
    </PeopleSession>
  );
}
