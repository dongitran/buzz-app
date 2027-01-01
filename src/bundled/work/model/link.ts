import { parseBuzzLink } from "../../../features/navigation/buzz-links";

export const WORK_PLUGIN_ID = "buzz.work";
export const WORK_PAGE_ID = "work";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type WorkLink = Readonly<{
  channelId?: string | undefined;
  taskId?: string | undefined;
}>;

/** `buzz://plugin?id=buzz.work&page=work&route.channel=…&route.task=…` */
export function workLink({ channelId, taskId }: WorkLink): string {
  const query = new URLSearchParams({ id: WORK_PLUGIN_ID, page: WORK_PAGE_ID });
  if (channelId) query.set("route.channel", channelId);
  if (taskId) query.set("route.task", taskId);
  return `buzz://plugin?${query.toString()}`;
}

/** Route params of the Work page; undefined when they are not ours. */
export function workRoute(
  params: Readonly<Record<string, string>> | undefined,
): WorkLink | undefined {
  const { channel, task, ...rest } = params ?? {};
  if (Object.keys(rest).length) return undefined;
  if (channel !== undefined && !UUID.test(channel)) return undefined;
  if (task !== undefined && !UUID.test(task)) return undefined;
  return { channelId: channel, taskId: task };
}

export function parseWorkLink(url: string): WorkLink | undefined {
  const link = parseBuzzLink(url);
  if (link?.format !== "plugin" || link.pluginId !== WORK_PLUGIN_ID)
    return undefined;
  return workRoute(link.params);
}
