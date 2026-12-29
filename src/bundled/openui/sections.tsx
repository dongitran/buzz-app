import { defineComponent } from "@openuidev/react-lang";
import { type ReactNode, useState } from "react";
import { z } from "zod/v4";
import { Accordion as HostAccordion } from "../../shared/design-system/ui/Accordion";
import { Tabs as HostTabs } from "../../shared/design-system/ui/Tabs";
import styles from "./OpenUI.module.css";
import { elements, text } from "./values";

// Each component needs its own schema object: the language tells components
// apart by it, so a shared one takes the name registered last.
const section = () =>
  z.object({
    value: z.string(),
    trigger: z.string(),
    content: z.array(z.any()),
  });

export const AccordionItem = defineComponent({
  name: "AccordionItem",
  props: section(),
  description: "One collapsible section.",
  component: () => null,
});

export const Accordion = defineComponent({
  name: "Accordion",
  props: z.object({ items: z.array(AccordionItem.ref) }),
  description: "Collapsible sections.",
  component: ({ props, renderNode }) => (
    <HostAccordion
      variant="section"
      // A half-filled form inside survives closing its section.
      keepMounted
      items={elements(props.items).map((item, index) => ({
        value: text(item.props.value) || String(index),
        title: text(item.props.trigger),
        content: (
          <div className={styles.flex} data-direction="column" data-gap="s">
            {renderNode(item.props.content)}
          </div>
        ),
      }))}
    />
  ),
});

export const TabItem = defineComponent({
  name: "TabItem",
  props: section(),
  description: "One tab.",
  component: () => null,
});

function Tabbed({
  items,
  renderNode,
}: {
  items: unknown;
  renderNode(value: unknown): ReactNode;
}) {
  const tabs = elements(items).map((item, index) => ({
    value: text(item.props.value) || String(index),
    label: text(item.props.trigger),
    content: item.props.content,
  }));
  const [chosen, setChosen] = useState<string>();
  const value = chosen ?? tabs[0]?.value ?? null;
  return (
    <HostTabs
      variant="panel"
      label="Sections"
      value={value}
      items={tabs}
      onValueChange={setChosen}
      renderPanel={(shown) => (
        <div className={styles.flex} data-direction="column" data-gap="s">
          {renderNode(tabs.find((tab) => tab.value === shown)?.content)}
        </div>
      )}
    />
  );
}

export const Tabs = defineComponent({
  name: "Tabs",
  props: z.object({ items: z.array(TabItem.ref) }),
  description: "Tabbed sections.",
  component: ({ props, renderNode }) => (
    <Tabbed items={props.items} renderNode={renderNode} />
  ),
});

export const StepsItem = defineComponent({
  name: "StepsItem",
  props: z.object({ title: z.string(), details: z.string() }),
  description: "One step.",
  component: () => null,
});

export const Steps = defineComponent({
  name: "Steps",
  props: z.object({ items: z.array(StepsItem.ref) }),
  description: "Numbered steps.",
  component: ({ props }) => (
    <ol className={styles.steps}>
      {elements(props.items).map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps are positions
        <li key={index}>
          <p className="text-label-sm">{text(item.props.title)}</p>
          <p>{text(item.props.details)}</p>
        </li>
      ))}
    </ol>
  ),
});
