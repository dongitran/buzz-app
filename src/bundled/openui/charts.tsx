import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import styles from "./OpenUI.module.css";
import { elements, list, number, text } from "./values";

/** The design system's series colours, repeating past the last one. */
const COLOURS = 8;
const colour = (index: number) =>
  `var(--chart-series-${(index % COLOURS) + 1})`;

function Legend({ names }: { names: readonly string[] }) {
  return (
    <ul className={styles.legend}>
      {names.map((name, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: series never move
        <li key={index}>
          <span
            aria-hidden="true"
            className={styles.swatch}
            style={{ background: colour(index) }}
          />
          {name}
        </li>
      ))}
    </ul>
  );
}

export const Series = defineComponent({
  name: "Series",
  props: z.object({
    category: z.string(),
    values: z.array(z.number().nullable()),
  }),
  description: "One data series of a chart.",
  component: () => null,
});

export const BarChart = defineComponent({
  name: "BarChart",
  props: z.object({
    labels: z.array(z.string()),
    series: z.array(Series.ref),
    variant: z.enum(["grouped", "stacked"]).optional(),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    height: z.number().optional(),
    stackGroups: z.any().optional(),
  }),
  description: "Bars comparing values across categories.",
  component: ({ props }) => {
    const series = elements(props.series).map((item) => ({
      name: text(item.props.category),
      values: list(item.props.values).map(number),
    }));
    const labels = list(props.labels).map(text);
    const stacked = props.variant === "stacked";
    const totals = labels.map((_, row) =>
      series.map((item) => Math.max(0, item.values[row] ?? 0)),
    );
    const most = Math.max(
      1,
      ...totals.map((values) =>
        stacked
          ? values.reduce((sum, value) => sum + value, 0)
          : Math.max(0, ...values),
      ),
    );
    const caption = [props.yLabel, props.xLabel].filter(Boolean).join(" by ");
    return (
      <figure className={styles.chart}>
        {caption && <figcaption className="text-caption">{caption}</figcaption>}
        {labels.map((label, row) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: categories never move
          <div key={row} className={styles.barRow}>
            <span className="text-caption">{label}</span>
            <div className={styles.bars} data-stacked={stacked || undefined}>
              {series.map((item, index) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: series never move
                  key={index}
                  className={styles.bar}
                  title={`${item.name}: ${item.values[row] ?? 0}`}
                  style={{
                    width: `${((totals[row]?.[index] ?? 0) / most) * 100}%`,
                    background: colour(index),
                  }}
                />
              ))}
            </div>
            <span className="text-caption">
              {series
                .map((item) => `${item.name} ${item.values[row] ?? 0}`)
                .join(", ")}
            </span>
          </div>
        ))}
        <Legend names={series.map((item) => item.name)} />
      </figure>
    );
  },
});

/** A circle of circumference 100 lets a slice's dash be its percentage. */
const RADIUS = 100 / (2 * Math.PI);

export const PieChart = defineComponent({
  name: "PieChart",
  props: z.object({
    labels: z.array(z.string()),
    values: z.array(z.number()),
    variant: z.enum(["pie", "donut"]).optional(),
    appearance: z.enum(["circular", "semiCircular"]).optional(),
  }),
  description: "Shares of a whole.",
  component: ({ props }) => {
    const labels = list(props.labels).map(text);
    const values = labels.map((_, index) =>
      Math.max(0, number(list(props.values)[index])),
    );
    const total = values.reduce((sum, value) => sum + value, 0);
    if (!total) return null;
    const donut = props.variant === "donut";
    let before = 0;
    return (
      <figure className={styles.pie}>
        <svg viewBox="0 0 42 42" role="img" aria-label={labels.join(", ")}>
          {values.map((value, index) => {
            const share = (value / total) * 100;
            const offset = 25 - before;
            before += share;
            return (
              <circle
                // biome-ignore lint/suspicious/noArrayIndexKey: slices never move
                key={index}
                cx="21"
                cy="21"
                r={donut ? RADIUS : RADIUS / 2}
                fill="none"
                style={{ stroke: colour(index) }}
                strokeWidth={donut ? 6 : RADIUS}
                strokeDasharray={
                  donut
                    ? `${share} ${100 - share}`
                    : `${share / 2} ${50 - share / 2}`
                }
                strokeDashoffset={donut ? offset : offset / 2}
              />
            );
          })}
        </svg>
        <Legend
          names={labels.map((label, index) => `${label}: ${values[index]}`)}
        />
      </figure>
    );
  },
});
