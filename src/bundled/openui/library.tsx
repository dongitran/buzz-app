/** OpenUI's own component library, which agents write their cards for, with
 * what a message from anyone may not do taken out. */
import { createLibrary, type DefinedComponent } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { createElement, useContext } from "react";
import styles from "./OpenUI.module.css";
import { withoutPictures } from "./pictures";
import { CanReply, onlyOpens, sendsReply, text, webAddress } from "./values";

type Official = DefinedComponent["component"];

/** Components that are only a picture: their description stands in for them. */
const PICTURES = new Set(["Image", "ImageBlock", "ImageGallery"]);

const Described: Official = ({ props }) => {
  const images = Array.isArray(props.images) ? props.images : [props];
  const words = images
    .map((image: unknown) =>
      typeof image === "object" && image !== null && "alt" in image
        ? text(image.alt)
        : "",
    )
    .filter(Boolean)
    .join(", ");
  return words ? <span className={styles.described}>{words}</span> : null;
};

/** A button that only opens a web page says where on hover; one that replies
 * waits until the message can be replied to. */
function guardedButton(Button: Official): Official {
  return function GuardedButton(args) {
    const canReply = useContext(CanReply);
    const address = onlyOpens(args.props.action);
    const button = createElement(Button, args);
    if (address !== undefined) {
      const url = webAddress(address);
      return url ? <span title={url.host}>{button}</span> : null;
    }
    if (canReply || !sendsReply(args.props.action)) return button;
    // A disabled field set disables the button in it.
    return (
      <fieldset disabled className={styles.inert}>
        {button}
      </fieldset>
    );
  };
}

function guarded(component: DefinedComponent): DefinedComponent {
  if (PICTURES.has(component.name))
    return { ...component, component: Described };
  const Inner =
    component.name === "Button"
      ? guardedButton(component.component)
      : component.component;
  return {
    ...component,
    component: function WithoutPictures(args) {
      return createElement(Inner, {
        ...args,
        props: withoutPictures(args.props),
      });
    },
  };
}

export const library = createLibrary({
  root: "Stack",
  components: Object.values(openuiLibrary.components).map(guarded),
});
