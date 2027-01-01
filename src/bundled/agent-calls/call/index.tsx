/** The button in the channel, the window of the call and its controls. */
import type { Context } from "@deepseek-ai/cordis";
import { parseCallTarget } from "../../../features/agent-calls/contracts";
import { webHost } from "../../../shared/host";
import { CallButton } from "./CallButton";
import { CallPanel } from "./CallPanel";
import { createFocusBack } from "./focus";
import { askTicket } from "./host";
import { liveKit } from "./live";
import { createPlaces } from "./places";
import { Calls } from "./service";

export function registerCall(ctx: Context): void {
  // Only the web build's host answers what a call asks it.
  if (!webHost) return;
  const calls = new Calls(liveKit, askTicket);
  const places = createPlaces();
  const focusBack = createFocusBack();
  ctx.effect(() => {
    const follow = () => {
      const { viewer } = ctx.relay.snapshot();
      // No viewer is a community that is still connecting, not a sign-out:
      // signing out reloads the page.
      if (viewer) places.signedIn(viewer);
      calls.accountIs(viewer);
    };
    follow();
    const stop = ctx.relay.subscribe(follow);
    return () => {
      stop();
      calls.leave();
      places.forget();
    };
  });
  ctx.panels.register({
    id: "call",
    title: "Call",
    // A call goes on when its view closes, and its tab stays until closed.
    inline: false,
    keepOpen: true,
    channelPlacement: "tab",
    matches: (target) => !!parseCallTarget(target),
    channelLauncher: (props) => (
      <CallButton
        {...props}
        calls={calls}
        places={places}
        focusBack={focusBack}
      />
    ),
    component: () => <CallPanel calls={calls} />,
  });
}
