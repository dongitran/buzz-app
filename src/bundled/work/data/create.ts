import type { RelaySession } from "../../../features/relay/session";
import type { WorkController } from "./controller";

/** Whether this community's relay can hold tasks. */
export function supportsWork(session: RelaySession): boolean {
  return (
    session.artifactSync === true &&
    !!session.configArtifactWriter &&
    !!session.snapshotRead
  );
}

/** The one controller of a relay session. */
export function workController(_session: RelaySession): WorkController {
  throw new Error("The Work data layer is not built yet");
}
