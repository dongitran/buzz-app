import {
  ACTION_STEPS,
  action as actionProp,
  type ActionPlan,
  defineComponent,
  useFormName,
  useTriggerAction,
} from "@openuidev/react-lang";
import { useContext } from "react";
import { z } from "zod/v4";
import { Button as HostButton } from "../../shared/design-system/ui/Button";
import styles from "./OpenUI.module.css";
import { CanReply, FieldLabels, formAnswers, webAddress } from "./values";

const variants = {
  primary: "prominent",
  secondary: "subtle",
  tertiary: "ghost",
} as const;

const isPlan = (value: unknown): value is ActionPlan =>
  typeof value === "object" &&
  value !== null &&
  "steps" in value &&
  Array.isArray(value.steps);

/** The address a button only opens, when that is all it does. */
function onlyOpens(action: ActionPlan | undefined) {
  const steps = action?.steps ?? [];
  const first = steps[0];
  return steps.length === 1 && first?.type === ACTION_STEPS.OpenUrl
    ? first.url
    : undefined;
}

/** A button with no action, or one that answers, sends a message. */
const answers = (action: ActionPlan | undefined) =>
  !action?.steps ||
  action.steps.some((step) => step.type === ACTION_STEPS.ToAssistant);

function LinkButton({
  label,
  url,
  variant,
}: {
  label: string;
  url: URL;
  variant: (typeof variants)[keyof typeof variants];
}) {
  return (
    <HostButton
      size="sm"
      variant={variant}
      nativeButton={false}
      role="link"
      title={url.host}
      render={(props) => (
        <a {...props} href={url.href} target="_blank" rel="noreferrer noopener">
          {props.children}
        </a>
      )}
    >
      {label}
    </HostButton>
  );
}

function ActionButton({
  label,
  action,
  variant,
}: {
  label: string;
  action: ActionPlan | undefined;
  variant: (typeof variants)[keyof typeof variants];
}) {
  const trigger = useTriggerAction();
  const formName = useFormName();
  const labels = useContext(FieldLabels);
  const canReply = useContext(CanReply);
  const address = onlyOpens(action);
  if (address !== undefined) {
    const url = webAddress(address);
    return url ? (
      <LinkButton label={label} url={url} variant={variant} />
    ) : null;
  }
  const blocked = answers(action) && !canReply;
  return (
    <HostButton
      size="sm"
      variant={variant}
      disabled={blocked}
      title={blocked ? "You can’t reply here" : undefined}
      onClick={() => {
        void trigger(label, formName, action, (stored) =>
          // Outside a form the store holds the block's own variables.
          formName ? formAnswers(stored?.[formName], labels) : {},
        );
      }}
    >
      {label}
    </HostButton>
  );
}

export const Button = defineComponent({
  name: "Button",
  props: z.object({
    label: z.string(),
    action: actionProp().optional(),
    variant: z.enum(["primary", "secondary", "tertiary"]).optional(),
    type: z.enum(["normal", "destructive"]).optional(),
    size: z.enum(["extra-small", "small", "medium", "large"]).optional(),
  }),
  description: "Answers the message or opens a web page.",
  component: ({ props }) => (
    <ActionButton
      label={props.label}
      action={isPlan(props.action) ? props.action : undefined}
      variant={variants[props.variant ?? "primary"]}
    />
  ),
});

export const Buttons = defineComponent({
  name: "Buttons",
  props: z.object({
    buttons: z.array(Button.ref),
    direction: z.enum(["row", "column"]).optional(),
  }),
  description: "A row of buttons.",
  component: ({ props, renderNode }) => (
    <div className={styles.buttons} data-direction={props.direction ?? "row"}>
      {renderNode(props.buttons)}
    </div>
  ),
});
