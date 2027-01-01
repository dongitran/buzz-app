/** A table of a board, with every row on it, so that any row or cell can be lit.
 * What stands in a cell is shown as text: nothing in it is carried out. */
import styles from "./Board.module.css";
import type { PlainTable } from "./card-content";

type Lettered = PlainTable["columns"][number] & Readonly<{ letter: string }>;

function Grid({
  columns,
  title,
}: {
  columns: readonly Lettered[];
  title: string;
}) {
  const length = Math.max(0, ...columns.map((c) => c.cells.length));
  const rows = Array.from({ length }, (_, row) => row + 1);
  return (
    <table className={styles.table} aria-label={title}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.letter}
              scope="col"
              data-numeric={column.numeric || undefined}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row} data-row={row}>
            {columns.map((column) => (
              <td
                key={column.letter}
                data-cell={`${column.letter}${row}`}
                data-numeric={column.numeric || undefined}
              >
                {column.cells[row - 1]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TableDrawing({
  table,
  title,
}: {
  table: PlainTable;
  title: string;
}) {
  const columns = table.columns.map((column, at) => ({
    ...column,
    // The letter that a cell of this column is named with, as in `B3`.
    letter: String.fromCharCode(65 + at),
  }));
  return (
    <>
      {table.heading && table.heading !== title && (
        <p className={styles.heading}>{table.heading}</p>
      )}
      {table.notes.map((note) => (
        <p key={note} className={styles.note}>
          {note}
        </p>
      ))}
      <Grid columns={columns} title={title} />
    </>
  );
}
