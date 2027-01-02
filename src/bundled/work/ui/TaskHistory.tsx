import { RelativeTime } from "../../../shared/relative-timestamp";
import type { WorkController } from "../data/controller";
import type { Task } from "../model/types";
import { historyLines } from "./history";
import { useHistory } from "./hooks";
import { usePeople } from "./people";
import styles from "./Work.module.css";

/** Who changed what, when. */
export function TaskHistory({
  controller,
  task,
}: {
  controller: WorkController;
  task: Task;
}) {
  const history = useHistory(controller, task);
  const revisions = history === "failed" ? [] : (history ?? []);
  const people = usePeople(
    revisions.flatMap((revision) => {
      const assignee = revision.task?.content.assignee?.pubkey;
      return assignee ? [revision.by, assignee] : [revision.by];
    }),
  );
  const lines = historyLines(revisions, people.name);
  return (
    <section className={styles.stack} aria-label="History">
      <h3 className="text-label">History</h3>
      {history === "failed" && (
        <p className="text-caption text-subtle">History couldn't be loaded.</p>
      )}
      <ol className={styles.history}>
        {lines.map((line) => (
          <li key={line.eventId} className="text-caption">
            {people.name(line.by)} {line.what}{" "}
            <span className="text-subtle">
              <RelativeTime time={line.at} />
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
