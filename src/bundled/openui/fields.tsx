import {
  defineComponent,
  reactive,
  useStateField,
} from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Input as HostInput } from "../../shared/design-system/ui/Input";
import { Select as HostSelect } from "../../shared/design-system/ui/Select";
import { Textarea } from "../../shared/design-system/ui/Textarea";
import { elements, text } from "./values";
import { useLabel } from "./labels";

// `rules` keeps its place in the argument order; answers are checked by eye.
const input = {
  name: z.string(),
  placeholder: z.string().optional(),
};

function TextField({
  name,
  placeholder,
  type,
  bound,
}: {
  name: string;
  placeholder: string | undefined;
  type: string | undefined;
  bound: unknown;
}) {
  const field = useStateField(name, bound);
  const label = useLabel(name);
  return (
    <HostInput
      {...label}
      name={field.name}
      type={type ?? "text"}
      placeholder={placeholder}
      value={text(field.value)}
      onValueChange={(value) => field.setValue(value)}
    />
  );
}

export const Input = defineComponent({
  name: "Input",
  props: z.object({
    ...input,
    type: z.enum(["text", "email", "password", "number", "url"]).optional(),
    rules: z.any().optional(),
    value: reactive(z.string().optional()),
  }),
  description: "A one-line answer.",
  component: ({ props }) => (
    <TextField
      name={props.name}
      placeholder={props.placeholder}
      // A password field would hide the answer from the person sending it.
      type={props.type === "password" ? "text" : props.type}
      bound={props.value}
    />
  ),
});

function LongField({
  name,
  placeholder,
  rows,
  bound,
}: {
  name: string;
  placeholder: string | undefined;
  rows: number | undefined;
  bound: unknown;
}) {
  const field = useStateField(name, bound);
  const label = useLabel(name);
  return (
    <Textarea
      {...label}
      name={field.name}
      rows={rows ?? 3}
      placeholder={placeholder}
      value={text(field.value)}
      onChange={(event) => field.setValue(event.target.value)}
    />
  );
}

export const TextArea = defineComponent({
  name: "TextArea",
  props: z.object({
    ...input,
    rows: z.number().optional(),
    rules: z.any().optional(),
    value: reactive(z.string().optional()),
  }),
  description: "A longer answer.",
  component: ({ props }) => (
    <LongField
      name={props.name}
      placeholder={props.placeholder}
      rows={props.rows}
      bound={props.value}
    />
  ),
});

const option = z.object({ value: z.string(), label: z.string() });

export const SelectItem = defineComponent({
  name: "SelectItem",
  props: option,
  description: "One choice of a list.",
  component: () => null,
});

function Choice({
  name,
  items,
  placeholder,
  bound,
}: {
  name: string;
  items: unknown;
  placeholder: string | undefined;
  bound: unknown;
}) {
  const field = useStateField(name, bound);
  const options = elements(items).map((item) => ({
    value: text(item.props.value),
    label: text(item.props.label),
  }));
  return (
    <HostSelect
      variant="compact"
      label={placeholder ?? name}
      placeholder={placeholder ?? "Choose"}
      value={text(field.value)}
      groups={[{ label: "", options }]}
      onValueChange={(value) => field.setValue(value)}
    />
  );
}

export const Select = defineComponent({
  name: "Select",
  props: z.object({
    name: z.string(),
    items: z.array(SelectItem.ref),
    placeholder: z.string().optional(),
    rules: z.any().optional(),
    value: reactive(z.string().optional()),
    size: z.enum(["small", "medium", "large"]).optional(),
  }),
  description: "Picks one value from a list.",
  component: ({ props }) => (
    <Choice
      name={props.name}
      items={props.items}
      placeholder={props.placeholder}
      bound={props.value}
    />
  ),
});
