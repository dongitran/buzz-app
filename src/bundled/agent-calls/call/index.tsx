/** The button in the channel, the window of the call and its controls. */
import type { Context } from "@deepseek-ai/cordis";
import {
  callTarget,
  parseCallTarget,
} from "../../../features/agent-calls/contracts";
import { PhoneIcon } from "../../../shared/design-system/icons";
import { webHost } from "../../../shared/host";
import { CallButton } from "./CallButton";
import { CallCapsule } from "./CallCapsule";
import { CallPanel } from "./CallPanel";
import { createFocusBack } from "./focus";
import { askTicket } from "./host";
import { liveKit } from "./live";
import { createPlaces, type PlaceBook } from "./places";
import { Calls } from "./service";
import type { Where } from "./state";

/** The status line of a call says when the browser has no network. */
function followNetwork(ctx: Context, calls: Calls): void {
  ctx.effect(() => {
    const changed = () => calls.networkIs(navigator.onLine);
    changed();
    window.addEventListener("online", changed);
    window.addEventListener("offline", changed);
    return () => {
      window.removeEventListener("online", changed);
      window.removeEventListener("offline", changed);
    };
  });
}

/** The one call of the page follows the account that is signed in, and ends
 * with the plugin. */
function follow(ctx: Context, calls: Calls, places: PlaceBook): void {
  ctx.effect(() => {
    const signedIn = () => {
      const { viewer } = ctx.relay.snapshot();
      // No viewer is a community that is still connecting, not a sign-out:
      // signing out reloads the page.
      if (viewer) places.signedIn(viewer);
      calls.accountIs(viewer);
    };
    signedIn();
    const stop = ctx.relay.subscribe(signedIn);
    return () => {
      stop();
      calls.leave();
      places.forget();
    };
  });
}

/** Goes to the channel of the call and opens its window there. */
function showWith(ctx: Context): (where: Where) => void {
  let show: (where: Where) => void = () => {};
  ctx.inject(["navigation"], (scope) => {
    show = ({ viewer, relay, channelId }) => {
      void scope.navigation
        .open({
          version: 1,
          kind: "conversation",
          scope: { viewer, communityOrigin: relay },
          channelId,
        })
        .then((result) => {
          if (result.status === "opened")
            ctx.panels.requestOpen({
              target: callTarget(channelId),
              channelId,
            });
        });
    };
  });
  return (where) => show(where);
}

export function registerCall(ctx: Context): void {
  // Only the web build's host answers what a call asks it.
  if (!webHost) return;
  const calls = new Calls(liveKit, askTicket);
  const places = createPlaces();
  const focusBack = createFocusBack();
  follow(ctx, calls, places);
  followNetwork(ctx, calls);
  const show = showWith(ctx);
  ctx.panels.register({
    id: "call",
    title: "Call",
    tabIcon: () => <PhoneIcon size="1rem" aria-hidden="true" />,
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
        relay={ctx.relay}
        focusBack={focusBack}
      />
    ),
    toolbar: () => (
      <CallCapsule calls={calls} focusBack={focusBack} show={show} />
    ),
    component: (props) => (
      <CallPanel
        {...props}
        calls={calls}
        book={places}
        relay={ctx.relay}
        focusBack={focusBack}
      />
    ),
  });
}
