import type { Context } from "@deepseek-ai/cordis";
import type { PluginModule } from "../../plugins/api";
import { ListChecksIcon } from "../../shared/design-system/icons/index";
import { parseWorkLink, WORK_PAGE_ID, workRoute } from "./model/link";
import {
  CreateTaskEntry,
  SummaryChipEntry,
  TaskLinkEntry,
} from "./ui/conversationEntries";
import { canCreateFrom, hasTaskTab } from "./ui/eligibility";
import { ChannelTasksEntry, TaskPanelEntry, WorkEntry } from "./ui/entries";

export const inject = [
  "pages",
  "panels",
  "conversation",
  "relay",
  "navigation",
];

// `workController` is only called by the surfaces: `apply` must run with no
// session.
export const apply: PluginModule["apply"] = (ctx) => {
  registerSurfaces(ctx);
  registerConversation(ctx);
};

function registerSurfaces(ctx: Context) {
  const hosted = { relay: ctx.relay, navigator: ctx.navigation };
  ctx.pages.register({
    id: WORK_PAGE_ID,
    title: "Work",
    layout: "workspace",
    primary: true,
    route: { version: 1, validate: (params) => !!workRoute(params) },
    component: (props) => <WorkEntry {...props} {...hosted} />,
  });
  ctx.panels.register({
    id: "task",
    title: "Task",
    addressable: true,
    channelPlacement: "tab",
    matches: (url) => !!parseWorkLink(url)?.taskId,
    component: (props) => <TaskPanelEntry {...props} {...hosted} />,
  });
  ctx.panels.register({
    id: "tasks",
    title: "Tasks",
    matches: () => false,
    channelPlacement: "tab",
    tabIcon: () => <ListChecksIcon size="1rem" />,
    channelMenu: { label: "Tasks", eligible: hasTaskTab },
    component: (props) => <ChannelTasksEntry {...props} {...hosted} />,
  });
}

function registerConversation(ctx: Context) {
  const hosted = { relay: ctx.relay, navigator: ctx.navigation };
  ctx.conversation.registerLinkPreview({
    id: "task",
    title: "Task links",
    matches: (url) => !!parseWorkLink(url)?.taskId,
    component: (props) => <TaskLinkEntry {...props} relay={hosted.relay} />,
  });
  if (ctx.conversation.summaryAccessories)
    ctx.conversation.registerAccessory({
      id: "task-chip",
      title: "Task status",
      placement: "summary",
      component: SummaryChipEntry,
    });
  ctx.conversation.registerMessageAction({
    id: "create-task",
    title: "Create task",
    icon: () => <ListChecksIcon size={16} aria-hidden="true" />,
    matches: canCreateFrom,
    component: (props) => <CreateTaskEntry {...props} {...hosted} />,
  });
}
