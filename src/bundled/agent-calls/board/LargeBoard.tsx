/** The drawing of a board opened large. It changes there when the board does,
 * and stays open. */
import { useRef, useState } from "react";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import { ArrowsOutIcon } from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import { Dialog } from "../../../shared/design-system/ui/Dialog";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import styles from "./Board.module.css";
import { type CallBoard, NOTHING } from "./boards";
import { Drawing } from "./Drawing";

type Props = Readonly<{
  board: CallBoard;
  pointer: BoardPointer | undefined;
  agent: string;
  /** Whether an older board than the newest is on the screen. */
  older: boolean;
  toNewest(): void;
}>;

/** Whether the viewer has taken hold of the large drawing. A new `fit` draws it
 * afresh, fitted to the window. */
function useHold() {
  const [taken, setTaken] = useState(false);
  const [away, setAway] = useState(false);
  const [fit, setFit] = useState(0);
  const settle = () => {
    setTaken(false);
    setAway(false);
    setFit((last) => last + 1);
  };
  return { taken, away, fit, settle, take: () => setTaken(true), setAway };
}

/** What is in the large view: the drawing, or that there is nothing. */
function Inside({
  board,
  pointer,
  hold,
}: {
  board: CallBoard;
  pointer: BoardPointer | undefined;
  hold: ReturnType<typeof useHold>;
}) {
  if (!board.shown) return <p className={styles.waiting}>{NOTHING}</p>;
  return (
    <Drawing
      key={hold.fit}
      board={board}
      pointer={pointer}
      follow={!hold.taken}
      expanded
      onTaken={hold.take}
      onAway={hold.setAway}
    />
  );
}

export function LargeBoard({ board, pointer, agent, older, toNewest }: Props) {
  const [open, setOpen] = useState(false);
  const expand = useRef<HTMLButtonElement>(null);
  const hold = useHold();
  return (
    <>
      <IconButton
        hint="familiar"
        ref={expand}
        aria-label="Expand drawing"
        title="Expand drawing"
        icon={<ArrowsOutIcon />}
        disabled={!board.shown}
        focusableWhenDisabled
        onClick={() => {
          hold.settle();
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
          (older || (hold.taken && hold.away)) && (
            <Button
              variant="subtle"
              onClick={() => {
                toNewest();
                hold.settle();
              }}
            >
              Back to {agent}
            </Button>
          )
        }
      >
        <Inside board={board} pointer={pointer} hold={hold} />
      </Dialog>
    </>
  );
}
