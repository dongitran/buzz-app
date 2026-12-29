import { defineComponent } from "@openuidev/react-lang";
import { type ReactNode, useState } from "react";
import { z } from "zod/v4";
import { Button } from "../../shared/design-system/ui/Button";
import styles from "./OpenUI.module.css";
import { elements, isElement, list, text } from "./values";

/** Long tables open a page at a time, so one message can't fill the thread. */
const ROWS = 20;
/** A column of labels this long at most stays on one line beside long prose. */
const SHORT = 16;

export const Col = defineComponent({
  name: "Col",
  props: z.object({
    label: z.string(),
    data: z.any(),
    type: z.enum(["string", "number", "action"]).optional(),
  }),
  description: "One table column: its header and one value per row.",
  component: () => null,
});

function Grid({
  columns,
  renderNode,
}: {
  columns: unknown;
  renderNode(value: unknown): ReactNode;
}) {
  const [all, setAll] = useState(false);
  const cols = elements(columns).map((column) => {
    const cells = list(column.props.data);
    return {
      label: text(column.props.label),
      numeric: column.props.type === "number",
      // A drawn element may hold prose of any length, so it may wrap.
      short: cells.every(
        (value) => !isElement(value) && text(value).length <= SHORT,
      ),
      cells,
    };
  });
  if (!cols.length) return null;
  const count = Math.max(...cols.map((col) => col.cells.length), 0);
  const shown = all ? count : Math.min(count, ROWS);
  const cell = (value: unknown) =>
    isElement(value) || Array.isArray(value) ? renderNode(value) : text(value);
  return (
    <div className={styles.tableFrame}>
      <table className={styles.table}>
        <thead>
          <tr>
            {cols.map((col, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns never move
              <th key={index} data-numeric={col.numeric || undefined}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: shown }, (_, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are positions
            <tr key={row}>
              {cols.map((col, index) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never move
                  key={index}
                  data-numeric={col.numeric || undefined}
                  data-short={col.short || undefined}
                >
                  {cell(col.cells[row])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {shown < count && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Show all {count} rows
        </Button>
      )}
    </div>
  );
}

export const Table = defineComponent({
  name: "Table",
  props: z.object({ columns: z.array(Col.ref) }),
  description: "A table built from columns.",
  component: ({ props, renderNode }) => (
    <Grid columns={props.columns} renderNode={renderNode} />
  ),
});

const valueSizes = {
  xs: "text-caption",
  sm: "",
  md: "text-body-lg",
  lg: "text-heading",
} as const;

export const Text = defineComponent({
  name: "Text",
  props: z.object({
    variant: z.enum(["text", "number"]).default("text"),
    value: z.string(),
    subtext: z.string().optional(),
    subtextVariant: z.enum(["text", "number", "metric"]).default("text"),
    size: z.enum(["xs", "sm", "md", "lg"]).default("sm"),
  }),
  description: "A value with an optional note under it.",
  component: ({ props }) => (
    <div>
      <p className={`${styles.textContent} ${valueSizes[props.size ?? "sm"]}`}>
        {text(props.value)}
      </p>
      {props.subtext && (
        <p className={`text-caption ${styles.subtle}`}>{props.subtext}</p>
      )}
    </div>
  ),
});

export const MetricIndicatorInline = defineComponent({
  name: "MetricIndicatorInline",
  props: z.object({
    value: z.string(),
    subtext: z.string().optional(),
    trend: z
      .object({ direction: z.enum(["up", "down"]), value: z.number() })
      .optional(),
  }),
  description: "A headline figure.",
  component: ({ props }) => (
    <div className={styles.metric}>
      <span className="text-heading">{text(props.value)}</span>
      {props.subtext && (
        <span className={`text-caption ${styles.subtle}`}>{props.subtext}</span>
      )}
      {props.trend && (
        <span className="text-caption">
          {props.trend.direction === "up" ? "▲" : "▼"} {props.trend.value}
          <span className="sr-only">
            {props.trend.direction === "up" ? " up" : " down"}
          </span>
        </span>
      )}
    </div>
  ),
});

export const OverviewCardItem = defineComponent({
  name: "OverviewCardItem",
  props: z.object({
    id: z.string().optional(),
    top: z.any(),
    bottom: z.any().optional(),
  }),
  description: "One figure in an overview: a label and its value.",
  component: () => null,
});

export const OverviewCardBlock = defineComponent({
  name: "OverviewCardBlock",
  props: z.object({
    items: z.array(OverviewCardItem.ref),
    layout: z.enum(["grid", "carousel"]).default("grid"),
    responsive: z.boolean().default(true),
    action: z.any().optional(),
    gap: z.union([z.number(), z.string()]).optional(),
  }),
  description: "A row of headline figures.",
  component: ({ props, renderNode }) => (
    <ul className={styles.overview}>
      {elements(props.items).map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a static list of figures
        <li key={index} className={styles.figure}>
          {renderNode(item.props.top)}
          {renderNode(item.props.bottom)}
        </li>
      ))}
    </ul>
  ),
});
