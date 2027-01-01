import type { Context } from "@deepseek-ai/cordis";
import { BoardPanel } from "./BoardPanel";
import { CallCard } from "./CallCard";
import { messageCall } from "./call";
import { cardPreviews } from "./preview";
import { parseBoardTarget } from "./target";

/** How the card of a call and a board look in a conversation. */
export function registerBoard(ctx: Context): void {
  const previews = cardPreviews(ctx.relay);
  ctx.conversation.registerMessage({
    id: "agent-call",
    title: "Call with an agent",
    matches: (message) => {
      const call = messageCall(message);
      if (call) previews.read(message, call);
      return !!call;
    },
    component: (props) => <CallCard {...props} relay={ctx.relay} />,
    ownsSurface: true,
    preview: previews.preview,
  });
  ctx.panels.register({
    id: "agent-call-board",
    title: "Board",
    matches: (target) => !!parseBoardTarget(target),
    component: (props) => <BoardPanel {...props} relay={ctx.relay} />,
  });
}
