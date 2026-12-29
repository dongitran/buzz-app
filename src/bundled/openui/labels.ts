import { useContext } from "react";
import { InField } from "./values";

/** An input on its own is named by the block's own name for it. */
export function useLabel(name: string) {
  return useContext(InField) ? {} : { "aria-label": name };
}
