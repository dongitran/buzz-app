import { useState } from "react";
import {
  ListChecksIcon,
  PlusIcon,
} from "../../../shared/design-system/icons/index";
import { FullPageSurface } from "../../../shared/design-system/ui/FullPageSurface";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import {
  PanelHeader,
  PanelHeaderLabel,
} from "../../../shared/design-system/ui/PanelHeader";
import type { WorkController } from "../data/controller";
import type { WorkLink } from "../model/link";
import { useTaskActions } from "./actions";
import { BoardNotice } from "./Board";
import { useBoard } from "./hooks";
import { ActionDialog } from "./ReviewSend";
import { TaskForm } from "./TaskForm";
import styles from "./Work.module.css";
import { WorkBoard } from "./WorkBoard";
import { filteredChannel, useFilter } from "./WorkFilters";

export type WorkPageProps = Readonly<{
  controller: WorkController;
  viewer: string;
  /** The page's address: a channel to show, or a task to open. */
  route: WorkLink;
  onRoute(route: WorkLink): void;
  onOpenThread(channelId: string, root: string): void;
}>;

export function WorkPage(props: WorkPageProps) {
  const { controller, viewer, route, onRoute } = props;
  const board = useBoard(controller);
  const actions = useTaskActions(controller);
  const [filter, setFilter] = useFilter(route);
  const [creating, setCreating] = useState(false);
  const writable = board.channels.filter((item) => item.writable);
  const preset = filteredChannel(filter);
  const startTask = () => setCreating(true);
  return (
    <FullPageSurface aria-label="Work">
      <div className={styles.surface}>
        <WorkHeader writable={!!writable.length} onNew={startTask} />
        {board.status === "ready" ? (
          <WorkBoard
            {...props}
            board={board}
            actions={actions}
            filter={filter}
            onFilter={setFilter}
            onNew={writable.length ? startTask : undefined}
          />
        ) : (
          <BoardNotice board={board} onRetry={controller.retry} />
        )}
      </div>
      <ActionDialog question={actions.question} />
      {creating && (
        <TaskForm
          controller={controller}
          viewer={viewer}
          channels={writable}
          initial={{
            channelId: writable.find((item) => item.id === preset)?.id,
          }}
          onClose={() => setCreating(false)}
          onCreated={(channelId, taskId) => {
            setCreating(false);
            onRoute({ channelId, taskId });
          }}
        />
      )}
    </FullPageSurface>
  );
}

function WorkHeader({
  writable,
  onNew,
}: {
  /** Some channel can take a new task. */
  writable: boolean;
  onNew(): void;
}) {
  return (
    <PanelHeader
      title={
        <PanelHeaderLabel title="Work" icon={<ListChecksIcon size="1rem" />} />
      }
      actions={
        <IconButton
          aria-label="New task"
          title="New task"
          size="toolbar"
          disabled={!writable}
          icon={<PlusIcon size="1rem" aria-hidden="true" />}
          onClick={onNew}
        />
      }
    />
  );
}
