/** A Mermaid drawing that changes while it is on the screen: the one before
 * stays until the next one is drawn. */
import type { Mounted, MountOptions } from "pele/lazy";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  MERMAID_RENDER_OPTIONS,
  mermaidValidator,
} from "../../mermaid/validate";
import styles from "./Board.module.css";
import { type Drawn, shortError } from "./drawn";
import { placesInDiagram } from "./places";

type Props = Readonly<{
  code: string;
  rev: number;
  title: string;
  expanded?: boolean | undefined;
  /** Called after each time the drawing is put on the screen. */
  onDrawn(drawn: Drawn): void;
}>;

type Job = Readonly<{
  element: HTMLElement;
  code: string;
  expanded: boolean;
  mounted: RefObject<Mounted | undefined>;
  /** False once a newer drawing has been asked for. */
  current(): boolean;
  done(): void;
  fail(message: string): void;
}>;

const words = (error: unknown): string =>
  error instanceof Error ? error.message : "This diagram couldn't be drawn.";

function options({ element, expanded, done, fail }: Job): MountOptions {
  // Labels follow the text size of the board, including enlarged text.
  const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
  return {
    ...MERMAID_RENDER_OPTIONS,
    zoom: expanded ? { always: true, controls: false } : false,
    ...(fontSize > 0 && { fontSize }),
    onRender: done,
    onError: (error) => fail(words(error)),
  };
}

async function draw(job: Job): Promise<void> {
  const { element, code, mounted, current, fail } = job;
  const problem = await mermaidValidator.validate(code);
  if (!current()) return;
  if (problem) return fail(problem);
  try {
    const { detectType, load, mount } = await import("pele/lazy");
    await load(detectType(code));
    if (!current()) return;
    if (mounted.current) mounted.current.update(code, options(job));
    else mounted.current = mount(element, code, options(job));
  } catch (error) {
    if (current()) fail(words(error));
  }
}

/** Draws `code` into `box`, again whenever it changes, and says what went wrong. */
function useDrawing(
  box: RefObject<HTMLDivElement | null>,
  {
    code,
    rev,
    expanded,
    onDrawn,
  }: Omit<Props, "title" | "expanded"> & {
    expanded: boolean;
  },
) {
  const mounted = useRef<Mounted>(undefined);
  const report = useRef(onDrawn);
  useLayoutEffect(() => {
    report.current = onDrawn;
  });
  const [failure, setFailure] = useState<{ code: string; message: string }>();
  useEffect(
    () => () => {
      mounted.current?.destroy();
      mounted.current = undefined;
    },
    [],
  );
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let live = true;
    const done = () => {
      setFailure(undefined);
      report.current({ rev, places: placesInDiagram(element) });
    };
    const fail = (message: string) => {
      mounted.current?.destroy();
      mounted.current = undefined;
      element.replaceChildren();
      setFailure({ code, message });
      report.current({ rev, places: [], error: shortError(message) });
    };
    const current = () => live;
    void draw({ element, code, expanded, mounted, current, done, fail });
    return () => {
      live = false;
    };
  }, [box, code, rev, expanded]);
  return failure;
}

export default function Diagram({
  code,
  rev,
  title,
  expanded = false,
  onDrawn,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const failure = useDrawing(box, { code, rev, expanded, onDrawn });
  return (
    <>
      <div
        ref={box}
        className={styles.diagram}
        data-diagram=""
        {...(!failure && { role: "img", "aria-label": title })}
      />
      {failure && (
        <>
          <p className={styles.error}>{failure.message}</p>
          <pre className={styles.source}>{failure.code}</pre>
        </>
      )}
    </>
  );
}
