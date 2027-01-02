import { lazy, Suspense } from "react";
import type { PluginModule } from "../../plugins/api";
import type { CodeBlockProps } from "../../features/conversation/contracts";
import { ContributionBoundary } from "../../features/conversation/ContributionBoundary";
import { Button } from "../../shared/design-system/ui/Button";
import styles from "./Unavailable.module.css";

// The language runtime loads with the first block, not with the app.
const OpenUIBlock = lazy(() => import("./OpenUIBlock"));

/** In place of a card that cannot be shown, such as when the file that draws
 * cards does not arrive: a failed load stays failed until the page reloads. */
function Unavailable({ code }: { code: string }) {
  return (
    <div className={styles.unavailable}>
      <p role="status">This card couldn’t be shown.</p>
      <Button size="sm" onClick={() => location.reload()}>
        Reload
      </Button>
      <details>
        <summary>Source</summary>
        <pre>
          <code>{code}</code>
        </pre>
      </details>
    </div>
  );
}

function OpenUIFence(props: CodeBlockProps) {
  return (
    <ContributionBoundary fallback={<Unavailable code={props.code} />}>
      <Suspense
        fallback={
          <pre>
            <code>{props.code}</code>
          </pre>
        }
      >
        <OpenUIBlock {...props} />
      </Suspense>
    </ContributionBoundary>
  );
}

const LANGUAGES = ["openui-lang", "openui"];

export const inject = ["conversation"];
export const apply: PluginModule["apply"] = (ctx) => {
  ctx.conversation.registerCodeBlock({
    id: "openui",
    title: "OpenUI",
    matches: (language) => LANGUAGES.includes(language.toLowerCase()),
    component: OpenUIFence,
  });
};
