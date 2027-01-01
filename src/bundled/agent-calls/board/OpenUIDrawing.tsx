/** A table or a chart that a board describes in OpenUI Lang. */
import { useEffect, useMemo } from "react";
import OpenUIBlock, { checkSource } from "../../openui/OpenUIBlock";
import styles from "./Board.module.css";
import type { CallBoard } from "./boards";
import { chartValues, plainTable } from "./card-content";
import { type Drawn, shortError } from "./drawn";
import { placesInCard } from "./places";
import { TableDrawing } from "./TableDrawing";

type Props = Readonly<{
  board: CallBoard;
  /** The place that is pointed at, named under a chart. */
  target: string | undefined;
  onDrawn(drawn: Drawn): void;
}>;

export default function OpenUIDrawing({ board, target, onDrawn }: Props) {
  const { content, rev, title } = board;
  const { root, problems } = useMemo(() => checkSource(content), [content]);
  const table = useMemo(
    () => (problems.length ? undefined : plainTable(root)),
    [root, problems],
  );
  useEffect(() => {
    onDrawn(
      problems.length
        ? { rev, places: [], error: shortError(problems.join("; ")) }
        : { rev, places: placesInCard(root) },
    );
  }, [rev, root, problems, onDrawn]);
  if (table) return <TableDrawing table={table} title={title} />;
  const values = target ? chartValues(root, target) : undefined;
  const isChart = chartValues(root, "1") !== undefined;
  return (
    <>
      <figure role={isChart ? "img" : undefined} aria-label={title}>
        <OpenUIBlock code={content} language="openui-lang" />
      </figure>
      {values && <p className={styles.values}>{values}</p>}
    </>
  );
}
