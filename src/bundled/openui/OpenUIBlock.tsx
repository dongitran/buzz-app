import {
  type ActionEvent,
  BuiltinActionType,
  createParser,
  type ParseResult,
  Renderer,
} from "@openuidev/react-lang";
import {
  defaultDarkTheme,
  defaultLightTheme,
  ThemeProvider,
} from "@openuidev/react-components/theme";
import "@openuidev/react-ui/components.css";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { CodeBlockProps } from "../../features/conversation/contracts";
import { library } from "./library";
import styles from "./OpenUI.module.css";
import { ReplyDialog } from "./ReplyDialog";
import {
  answerText,
  CanReply,
  formAnswers,
  formFields,
  webAddress,
} from "./values";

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

/** Reads a source without drawing it: the card that it describes, and what is
 * wrong with it in the words that a drawn card uses. */
export function checkSource(code: string): {
  root: unknown;
  problems: string[];
} {
  const result = createParser(library.toJSONSchema(), "Stack").parse(
    code.replaceAll("@\u2060", "@"),
  );
  const problems = missingParts(result);
  if (!result.root) problems.push("The block has nothing to draw");
  return { root: result.root, problems: [...new Set(problems)] };
}

/** OpenUI names "Inter" in each of its text styles; the app's copy of that font
 * is called "Inter Variable". */
const inAppFont = (theme: typeof defaultLightTheme) =>
  Object.fromEntries(
    Object.entries(theme).map(([name, value]) => [
      name,
      typeof value === "string"
        ? value.replace('"Inter"', '"Inter Variable", "Inter"')
        : value,
    ]),
  );
const LIGHT = inAppFont(defaultLightTheme);
const DARK = inAppFont(defaultDarkTheme);

/** The mode the app is showing, which is not always the system's: OpenUI's own
 * stylesheet would follow the system. */
const colorMode = () =>
  document.documentElement.dataset.colorMode === "dark" ? "dark" : "light";

function followColorMode(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {
    attributeFilter: ["data-color-mode"],
  });
  return () => observer.disconnect();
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

/** What the drawn card says about itself, and the reply one of its buttons is
 * waiting to have confirmed. */
function useCard() {
  const [drawn, setDrawn] = useState<{ empty: boolean; reasons: string[] }>();
  const [broken, setBroken] = useState<string[]>([]);
  const [pending, setPending] = useState<string>();
  const card = useRef<unknown>(null);
  // A part that breaks as it is drawn leaves nothing behind but this message.
  const fail = useCallback((errors: { code: string; message: string }[]) => {
    const messages = errors
      .filter((error) => error.code === "render-error")
      .map((error) => error.message);
    if (messages.length) setBroken(messages);
  }, []);
  const read = useCallback((result: ParseResult | null) => {
    if (!result) return;
    card.current = result.root;
    const reasons = [...new Set(missingParts(result))];
    const empty = !result.root && !result.rootExpression;
    setDrawn({ empty, reasons });
  }, []);
  const act = useCallback((event: ActionEvent) => {
    if (event.type === BuiltinActionType.OpenUrl) {
      const url = webAddress(event.params.url);
      if (url) window.open(url.href, "_blank", "noopener,noreferrer");
    } else if (event.type === BuiltinActionType.ContinueConversation) {
      // Outside a form the state holds the block's own variables.
      const { formName, formState, humanFriendlyMessage } = event;
      const answers = formName
        ? formAnswers(formState?.[formName], formFields(card.current, formName))
        : {};
      setPending(answerText(humanFriendlyMessage, answers));
    }
  }, []);
  return { drawn, broken, pending, setPending, read, act, fail };
}

export default function OpenUIBlock({ code, reply }: CodeBlockProps) {
  const { drawn, broken, pending, setPending, read, act, fail } = useCard();
  const mode = useSyncExternalStore(followColorMode, colorMode);
  if (code.length > LONGEST_BLOCK) return <Source code={code} />;
  const reasons = [...new Set([...(drawn?.reasons ?? []), ...broken])];
  return (
    // The marker keeps the app's and the message body's base styles off the
    // card, which would otherwise repaint OpenUI's buttons.
    <div className={styles.block} data-buzz-ui="">
      <ThemeProvider
        mode={mode}
        lightTheme={LIGHT}
        darkTheme={DARK}
        cssSelector={`.${styles.block}`}
      >
        <CanReply value={!!reply}>
          <Renderer
            // Agents' messages can carry a word joiner after "@", so that it
            // mentions nobody; OpenUI would not know `@ToAssistant` with it.
            response={code.replaceAll("@\u2060", "@")}
            library={library}
            onAction={act}
            onParseResult={read}
            onError={fail}
            // Nothing about a message leaves the app.
            publishObservability={false}
          />
        </CanReply>
      </ThemeProvider>
      {drawn?.empty ? (
        <Source code={code} />
      ) : (
        !!reasons.length && <Notice code={code} reasons={reasons} />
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
