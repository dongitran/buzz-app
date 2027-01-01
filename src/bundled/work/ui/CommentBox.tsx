import { type FormEvent, useState } from "react";
import { Button } from "../../../shared/design-system/ui/Button";
import { Field } from "../../../shared/design-system/ui/Field";
import { Textarea } from "../../../shared/design-system/ui/Textarea";
import { COMMENT_MAX_CHARS } from "../model/types";
import styles from "./Work.module.css";

/** A message to send about a task; the text stays until it is sent. */
export function CommentBox({
  label,
  submit,
  disabled,
  onSubmit,
  onCancel,
}: {
  label: string;
  submit: string;
  disabled: boolean;
  onSubmit(text: string): Promise<boolean>;
  onCancel?(): void;
}) {
  const [text, setText] = useState("");
  const send = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onSubmit(text.trim())) setText("");
  };
  return (
    <form className={styles.stack} onSubmit={(event) => void send(event)}>
      <Field label={label}>
        <Textarea
          value={text}
          maxLength={COMMENT_MAX_CHARS}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <div className={styles.row}>
        <Button type="submit" size="sm" disabled={disabled || !text.trim()}>
          {submit}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
