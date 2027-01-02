import { AlertDialog } from "../../../shared/design-system/ui/AlertDialog";
import { Button } from "../../../shared/design-system/ui/Button";
import { Dialog } from "../../../shared/design-system/ui/Dialog";
import type { Question } from "./actions";
import { usePeople } from "./people";
import styles from "./Work.module.css";

/** The question an action is waiting on, if any. */
export function ActionDialog({ question }: { question: Question | undefined }) {
  if (!question) return null;
  return question.step === "ask" ? (
    <SendQuestion question={question} />
  ) : (
    <ReviewSend question={question} />
  );
}

function SendQuestion({
  question,
}: {
  question: Extract<Question, { step: "ask" }>;
}) {
  const { agent, task, keep, answer } = question;
  const name = usePeople([agent]).name(agent);
  const cancel = () => answer(undefined);
  return (
    <AlertDialog
      title="Send to agent?"
      description={`${name} gets “${task.title}” and starts working on it.`}
      onClose={cancel}
      actions={
        <>
          <Button onClick={cancel}>Cancel</Button>
          <Button onClick={() => answer("keep")}>{keep}</Button>
          <Button variant="prominent" onClick={() => answer("send")}>
            Send
          </Button>
        </>
      }
    />
  );
}

/** Text someone else wrote is read before it goes out in the viewer's name. */
function ReviewSend({
  question,
}: {
  question: Extract<Question, { step: "review" }>;
}) {
  const { task, editor, answer } = question;
  const people = usePeople(editor ? [editor] : []);
  const source = editor
    ? `${people.name(editor)} last changed the title or description.`
    : "Read what the agent will get.";
  return (
    <Dialog
      open
      title="Review before sending"
      description={`${source} It goes to the agent in your name.`}
      onOpenChange={(open) => !open && answer(false)}
      actions={
        <>
          <Button onClick={() => answer(false)}>Cancel</Button>
          <Button variant="prominent" onClick={() => answer(true)}>
            Send
          </Button>
        </>
      }
    >
      <p className="text-label">{task.title}</p>
      <p className={styles.sentText}>
        {task.content.description || "No description."}
      </p>
    </Dialog>
  );
}
