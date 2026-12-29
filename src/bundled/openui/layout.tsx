import {
  defineComponent,
  reactive,
  useStateField,
} from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Badge, type BadgeTone } from "../../shared/design-system/ui/Badge";
import styles from "./OpenUI.module.css";
import { list, text } from "./values";

// Argument order is the language's contract: blocks pass these by position.
const flex = {
  direction: z.enum(["row", "column"]).optional(),
  gap: z.enum(["none", "xs", "s", "m", "l", "xl", "2xl"]).optional(),
  align: z.enum(["start", "center", "end", "stretch", "baseline"]).optional(),
  justify: z
    .enum(["start", "center", "end", "between", "around", "evenly"])
    .optional(),
  wrap: z.boolean().optional(),
};
type Flex = Partial<Record<keyof typeof flex, unknown>>;

const flexData = (props: Flex, direction: "row" | "column") => ({
  "data-direction": text(props.direction) || direction,
  "data-gap": text(props.gap) || "m",
  "data-align": text(props.align) || undefined,
  "data-justify": text(props.justify) || undefined,
  "data-wrap": props.wrap === true || undefined,
});

export const Stack = defineComponent({
  name: "Stack",
  props: z.object({ children: z.array(z.any()), ...flex }),
  description: "Lays its children out in a row or column.",
  component: ({ props, renderNode }) => (
    <div className={styles.flex} {...flexData(props, "column")}>
      {renderNode(props.children)}
    </div>
  ),
});

export const Card = defineComponent({
  name: "Card",
  props: z.object({
    children: z.array(z.any()),
    variant: z.enum(["card", "sunk", "clear"]).optional(),
    ...flex,
  }),
  description: "A bordered group of content.",
  component: ({ props, renderNode }) => (
    <div
      className={`${styles.flex} ${styles.card}`}
      data-variant={props.variant ?? "card"}
      {...flexData(props, "column")}
    >
      {renderNode(props.children)}
    </div>
  ),
});

export const CardHeader = defineComponent({
  name: "CardHeader",
  props: z.object({
    title: z.string().optional(),
    subtitle: z.string().optional(),
  }),
  description: "A card's title and subtitle.",
  component: ({ props }) => (
    <div className={styles.header}>
      {props.title && <p className="text-label-sm">{props.title}</p>}
      {props.subtitle && (
        <p className={`text-caption ${styles.subtle}`}>{props.subtitle}</p>
      )}
    </div>
  ),
});

function Banner({
  tone,
  title,
  description,
  visible,
}: {
  tone: string;
  title: string;
  description: string;
  visible: unknown;
}) {
  // A `$variable` here shows and hides the banner as the block changes it.
  const field = useStateField("visible", visible);
  return field.value === false ? null : (
    <div className={styles.callout} data-tone={tone}>
      <p className="text-label-sm">{title}</p>
      {description && <p>{description}</p>}
    </div>
  );
}

export const Callout = defineComponent({
  name: "Callout",
  props: z.object({
    variant: z.enum(["info", "warning", "error", "success", "neutral"]),
    title: z.string(),
    description: z.string(),
    visible: reactive(z.boolean().optional()),
  }),
  description: "A short notice with a tone.",
  component: ({ props }) => (
    <Banner
      tone={props.variant}
      title={props.title}
      description={props.description}
      visible={props.visible}
    />
  ),
});

/** The language's text sizes as the design system's type roles. */
const sizes = {
  small: "text-caption",
  default: "",
  large: "text-body-lg",
  "small-heavy": "text-label-sm",
  "large-heavy": "text-label",
} as const;

export const TextContent = defineComponent({
  name: "TextContent",
  props: z.object({
    text: z.string(),
    size: z
      .enum(["small", "default", "large", "small-heavy", "large-heavy"])
      .optional(),
  }),
  description: "A paragraph.",
  component: ({ props }) => (
    <p className={`${styles.textContent} ${sizes[props.size ?? "default"]}`}>
      {text(props.text)}
    </p>
  ),
});

export const TagBlock = defineComponent({
  name: "TagBlock",
  props: z.object({
    tags: z.array(z.string()),
    size: z.enum(["sm", "md", "lg"]).optional(),
  }),
  description: "A row of labels.",
  component: ({ props }) => (
    <div className={styles.tags}>
      {list(props.tags).map((tag, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a static list of labels
        <Badge key={index}>{text(tag)}</Badge>
      ))}
    </div>
  ),
});

const tones: Record<string, BadgeTone> = {
  success: "success",
  warning: "warning",
  danger: "danger",
};

export const Tag = defineComponent({
  name: "Tag",
  props: z.object({
    text: z.string(),
    icon: z.any().optional(),
    size: z.enum(["sm", "md", "lg"]).optional(),
    variant: z
      .enum(["neutral", "info", "success", "warning", "danger"])
      .optional(),
  }),
  description: "One label.",
  component: ({ props }) => (
    <Badge tone={tones[props.variant ?? ""] ?? "neutral"}>
      {text(props.text)}
    </Badge>
  ),
});

export const Separator = defineComponent({
  name: "Separator",
  props: z.object({
    orientation: z.enum(["horizontal", "vertical"]).optional(),
    decorative: z.boolean().optional(),
  }),
  description: "A dividing line.",
  component: () => <hr className={styles.separator} />,
});
