import { useState } from "react";
import type { CodeBlockReply } from "../../features/conversation/contracts";
import { AlertDialog } from "../../shared/design-system/ui/AlertDialog";
import { Button } from "../../shared/design-system/ui/Button";
import styles from "./OpenUI.module.css";

/** A block chooses the words and the viewer's name goes on them, so nothing is
 * sent before they have read it. */
export function ReplyDialog({
  text,
  reply,
  onClose,
}: {
  text: string;
  reply: CodeBlockReply;
  onClose(): void;
}) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = () => {
    setSending(true);
    setFailed(false);
    reply.send(text).then(onClose, () => {
      setSending(false);
      setFailed(true);
    });
  };
  return (
    <AlertDialog
      title="Send this reply?"
      description={
        reply.to
          ? `It is posted in the thread and notifies ${reply.to}.`
          : "It is posted in the thread."
      }
      pending={sending}
      onClose={onClose}
      actions={
        <>
          <Button disabled={sending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="prominent" loading={sending} onClick={send}>
            Send
          </Button>
        </>
      }
    >
      <blockquote className={styles.preview}>
        {reply.to ? `@${reply.to} ${text}` : text}
      </blockquote>
      {failed && <p role="alert">The reply couldn’t be sent. Try again.</p>}
    </AlertDialog>
  );
}
