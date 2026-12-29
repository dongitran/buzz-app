import { defineComponent, FormNameContext } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Field } from "../../shared/design-system/ui/Field";
import { Buttons } from "./buttons";
import styles from "./OpenUI.module.css";
import { elements, FieldLabels, InField, isElement, text } from "./values";

export const FormControl = defineComponent({
  name: "FormControl",
  props: z.object({
    label: z.string(),
    input: z.any(),
    hint: z.string().optional(),
  }),
  description: "A labelled field.",
  component: ({ props, renderNode }) =>
    // A field names every box inside it alike, so boxes get a fieldset.
    isElement(props.input) && props.input.typeName === "CheckBoxGroup" ? (
      <fieldset className={styles.fieldset}>
        <legend className="text-label-sm">{props.label}</legend>
        {renderNode(props.input)}
        {props.hint && (
          <p className={`text-caption ${styles.subtle}`}>{props.hint}</p>
        )}
      </fieldset>
    ) : (
      <Field label={props.label} description={props.hint} nativeLabel={false}>
        <InField value>{renderNode(props.input)}</InField>
      </Field>
    ),
});

/** Field names to their labels, so a sent form reads as it looked. */
const fieldLabels = (fields: unknown) =>
  new Map(
    elements(fields).flatMap((field) => {
      const input = field.props.input;
      return isElement(input)
        ? [[text(input.props.name), text(field.props.label)] as const]
        : [];
    }),
  );

export const Form = defineComponent({
  name: "Form",
  props: z.object({
    name: z.string(),
    buttons: Buttons.ref,
    fields: z.array(FormControl.ref).default([]),
  }),
  description: "Fields with the buttons that send them.",
  component: ({ props, renderNode }) => (
    <FormNameContext.Provider value={props.name}>
      <FieldLabels value={fieldLabels(props.fields)}>
        <form
          aria-label={props.name}
          className={styles.form}
          onSubmit={(event) => event.preventDefault()}
        >
          {renderNode(props.fields)}
          {renderNode(props.buttons)}
        </form>
      </FieldLabels>
    </FormNameContext.Provider>
  ),
});
