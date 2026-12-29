import { lazy, Suspense } from "react";
import type { PluginModule } from "../../plugins/api";
import type { CodeBlockProps } from "../../features/conversation/contracts";

// The language runtime loads with the first block, not with the app.
const OpenUIBlock = lazy(() => import("./OpenUIBlock"));

function OpenUIFence(props: CodeBlockProps) {
  return (
    <Suspense
      fallback={
        <pre>
          <code>{props.code}</code>
        </pre>
      }
    >
      <OpenUIBlock {...props} />
    </Suspense>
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
