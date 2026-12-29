import {
  defineComponent,
  reactive,
  useFormName,
  useSetDefaultValue,
  useStateField,
} from "@openuidev/react-lang";
import { type ReactNode, useContext } from "react";
import { z } from "zod/v4";
import {
  Checkbox,
  CheckboxGroup,
} from "../../shared/design-system/ui/Checkbox";
import { Field } from "../../shared/design-system/ui/Field";
import {
  Radio,
  RadioGroup as HostRadios,
} from "../../shared/design-system/ui/RadioGroup";
import { elements, InField, text } from "./values";
import { useLabel } from "./labels";

/** The design system's options must sit in a field; a group a block places on
 * its own gets one, named by the block. */
function Grouped({ name, children }: { name: string; children: ReactNode }) {
  return useContext(InField) ? (
    children
  ) : (
    <Field label={name} labelVisibility="hidden" nativeLabel={false}>
      {children}
    </Field>
  );
}

export const RadioItem = defineComponent({
  name: "RadioItem",
  props: z.object({
    label: z.string(),
    description: z.string(),
    value: z.string(),
  }),
  description: "One option.",
  component: () => null,
});

function Radios({
  name,
  items,
  fallback,
  bound,
}: {
  name: string;
  items: unknown;
  fallback: string | undefined;
  bound: unknown;
}) {
  const field = useStateField(name, bound);
  const formName = useFormName();
  const label = useLabel(name);
  useSetDefaultValue({
    ...(formName ? { formName } : {}),
    componentType: "RadioGroup",
    name,
    existingValue: field.value,
    defaultValue: fallback,
  });
  return (
    <HostRadios
      {...label}
      value={text(field.value ?? fallback)}
      onValueChange={(value) => field.setValue(value)}
    >
      {elements(items).map((item, index) => (
        <Radio
          // biome-ignore lint/suspicious/noArrayIndexKey: options never move
          key={index}
          value={text(item.props.value)}
          label={text(item.props.label)}
          description={text(item.props.description) || undefined}
        />
      ))}
    </HostRadios>
  );
}

export const RadioGroup = defineComponent({
  name: "RadioGroup",
  props: z.object({
    name: z.string(),
    items: z.array(RadioItem.ref),
    defaultValue: z.string().optional(),
    rules: z.any().optional(),
    value: reactive(z.string().optional()),
  }),
  description: "Picks one option.",
  component: ({ props }) => (
    <Grouped name={props.name}>
      <Radios
        name={props.name}
        items={props.items}
        fallback={props.defaultValue}
        bound={props.value}
      />
    </Grouped>
  ),
});

export const CheckBoxItem = defineComponent({
  name: "CheckBoxItem",
  props: z.object({
    label: z.string(),
    description: z.string(),
    name: z.string(),
    defaultChecked: z.boolean().optional(),
  }),
  description: "One checkbox.",
  component: () => null,
});

function Checks({
  name,
  items,
  bound,
}: {
  name: string;
  items: unknown;
  bound: unknown;
}) {
  const field = useStateField(name, bound);
  const label = useLabel(name);
  const boxes = elements(items).map((item) => ({
    name: text(item.props.name),
    label: text(item.props.label),
    description: text(item.props.description) || undefined,
    initially: item.props.defaultChecked === true,
  }));
  const stored: object =
    typeof field.value === "object" && field.value ? field.value : {};
  const checked = boxes
    .filter((box) => {
      const entry = Object.entries(stored).find(([key]) => key === box.name);
      return entry ? entry[1] === true : box.initially;
    })
    .map((box) => box.name);
  return (
    <CheckboxGroup
      {...label}
      value={checked}
      onValueChange={(next: string[]) =>
        field.setValue(
          Object.fromEntries(
            boxes.map((box) => [box.name, next.includes(box.name)]),
          ),
        )
      }
    >
      {boxes.map((box) => (
        <Checkbox
          key={box.name}
          value={box.name}
          label={box.label}
          description={box.description}
        />
      ))}
    </CheckboxGroup>
  );
}

export const CheckBoxGroup = defineComponent({
  name: "CheckBoxGroup",
  props: z.object({
    name: z.string(),
    items: z.array(CheckBoxItem.ref),
    rules: z.any().optional(),
    value: reactive(z.record(z.string(), z.boolean()).optional()),
  }),
  description: "Picks any number of options.",
  component: ({ props }) => (
    <Checks name={props.name} items={props.items} bound={props.value} />
  ),
});
