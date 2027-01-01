/** The drawing of a board opened large. It changes there when the board does,
 * and stays open. */
import { useRef, useState } from "react";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import { ArrowsOutIcon } from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import { Dialog } from "../../../shared/design-system/ui/Dialog";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import type { CallBoard } from "./boards";
import { Drawing } from "./Drawing";

type Props = Readonly<{
  board: CallBoard;
  pointer: BoardPointer | undefined;
  agent: string;
  /** Whether an older board than the newest is on the screen. */
  older: boolean;
  toNewest(): void;
}>;

export function LargeBoard({ board, pointer, agent, older, toNewest }: Props) {
  const [open, setOpen] = useState(false);
  const expand = useRef<HTMLButtonElement>(null);
  const [taken, setTaken] = useState(false);
  const [away, setAway] = useState(false);
  // A new number draws it afresh, fitted to the window.
  const [fit, setFit] = useState(0);
  const settle = () => {
    setTaken(false);
    setAway(false);
    setFit((last) => last + 1);
  };
  return (
    <>
      <IconButton
        hint="familiar"
        ref={expand}
        aria-label="Expand drawing"
        title="Expand drawing"
        icon={<ArrowsOutIcon />}
        onClick={() => {
          settle();
          setOpen(true);
        }}
      />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={board.title}
        size="expanded"
        closeLabel="Close drawing"
        finalFocus={expand}
        leadingActions={
          (older || (taken && away)) && (
            <Button
              variant="subtle"
              onClick={() => {
                toNewest();
                settle();
              }}
            >
              Back to {agent}
            </Button>
          )
        }
      >
        <Drawing
          key={fit}
          board={board}
          pointer={pointer}
          follow={!taken}
          expanded
          onTaken={() => setTaken(true)}
          onAway={setAway}
        />
      </Dialog>
    </>
  );
}
