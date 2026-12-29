import {
  type ActionEvent,
  BuiltinActionType,
  type ParseResult,
  Renderer,
} from "@openuidev/react-lang";
import { useCallback, useState } from "react";
import type { CodeBlockProps } from "../../features/conversation/contracts";
import { library } from "./library";
import styles from "./OpenUI.module.css";
import { ReplyDialog } from "./ReplyDialog";
import { answerText, CanReply, webAddress } from "./values";

/** Past this a block is shown as code: drawing it would stall the thread. */
const LONGEST_BLOCK = 100_000;

/** What the drawing leaves out: unknown components, broken calls, names used
 * and never defined, and a block cut off before its end. */
function missingParts(result: ParseResult): string[] {
  const { errors, unresolved, incomplete } = result.meta;
  return [
    ...errors
      .filter((error) => error.severity !== "warning")
      .map((error) => error.message),
    ...unresolved.map((name) => `“${name}” is used and never defined`),
    ...(incomplete ? ["The block ends before it is complete"] : []),
  ];
}

function Source({ code }: { code: string }) {
  return (
    <pre className={styles.source}>
      <code>{code}</code>
    </pre>
  );
}

function Notice({ code, reasons }: { code: string; reasons: string[] }) {
  return (
    <details className={styles.notice}>
      <summary>Part of this card couldn’t be drawn</summary>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <Source code={code} />
    </details>
  );
}

export default function OpenUIBlock({ code, reply }: CodeBlockProps) {
  const [drawn, setDrawn] = useState<{ empty: boolean; reasons: string[] }>();
  const [pending, setPending] = useState<string>();
  const read = useCallback((result: ParseResult | null) => {
    if (!result) return;
    const reasons = [...new Set(missingParts(result))];
    const empty = !result.root && !result.rootExpression;
    setDrawn({ empty, reasons });
  }, []);
  const act = useCallback((event: ActionEvent) => {
    if (event.type === BuiltinActionType.OpenUrl) {
      const url = webAddress(event.params.url);
      if (url) window.open(url.href, "_blank", "noopener,noreferrer");
    } else if (event.type === BuiltinActionType.ContinueConversation)
      setPending(answerText(event.humanFriendlyMessage, event.formState));
  }, []);
  if (code.length > LONGEST_BLOCK) return <Source code={code} />;
  return (
    <div className={styles.block}>
      <CanReply value={!!reply}>
        <Renderer
          response={code}
          library={library}
          onAction={act}
          onParseResult={read}
          // Nothing about a message leaves the app.
          publishObservability={false}
        />
      </CanReply>
      {drawn?.empty ? (
        <Source code={code} />
      ) : (
        !!drawn?.reasons.length && (
          <Notice code={code} reasons={drawn.reasons} />
        )
      )}
      {pending !== undefined && reply && (
        <ReplyDialog
          text={pending}
          reply={reply}
          onClose={() => setPending(undefined)}
        />
      )}
    </div>
  );
}
