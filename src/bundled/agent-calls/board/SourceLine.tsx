/** Where the content of a board comes from, as text. An address in it is a link
 * only if it begins with `https://`. */
import styles from "./Board.module.css";

/** The text in parts, each address apart without the punctuation around it. */
export function sourceParts(
  text: string,
): readonly Readonly<{ text: string; href?: string }>[] {
  const address = /https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]}]/g;
  const parts: { text: string; href?: string }[] = [];
  let read = 0;
  for (const found of text.matchAll(address)) {
    if (found.index > read) parts.push({ text: text.slice(read, found.index) });
    parts.push({ text: found[0], href: found[0] });
    read = found.index + found[0].length;
  }
  if (read < text.length) parts.push({ text: text.slice(read) });
  return parts;
}

export function SourceLine({ text }: { text: string }) {
  let at = 0;
  return (
    <p className={styles.origin}>
      {sourceParts(text).map((part) => {
        const key = at;
        at += part.text.length;
        return part.href ? (
          <a
            key={key}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {part.text}
          </a>
        ) : (
          <span key={key}>{part.text}</span>
        );
      })}
    </p>
  );
}
