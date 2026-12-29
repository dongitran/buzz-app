/** The styled QR code, drawn as src-tauri/src/qr.rs draws it. */
import { encode } from "uqr";
import reveal from "../../src-tauri/src/qr-reveal.css?raw";

export type QrVariant = "light" | "dark";
const MAX_VALUE = 2048;

export function renderQr(
  value: string,
  variant: QrVariant,
  icon: string,
): string {
  if (!value || value.length > MAX_VALUE)
    throw new Error("Couldn’t create the QR code.");
  const [background, ink] =
    variant === "dark" ? ["black", "white"] : ["white", "black"];
  const { data, size } = encode(value, { ecc: "M", border: 0 });
  const extent = size + 8;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="-4 -4 ${extent} ${extent}">`,
    `<rect x="-4" y="-4" width="${extent}" height="${extent}" fill="${background}"/>`,
    `<g fill="${ink}"><style>${reveal}</style>`,
    dots(data, size),
    "</g>",
    finders(size, ink, background),
    logo(size, icon),
    "</svg>",
  ].join("");
}

/** The logo's square: a tenth of the area, an odd number of modules. */
function center(size: number): number {
  const side = Math.floor(Math.sqrt(size * size * 0.1));
  return side % 2 === 0 ? side - 1 : side;
}

function dots(data: boolean[][], size: number): string {
  const hole = center(size);
  const start = (size - hole) / 2;
  const inHole = (at: number) => at >= start && at < start + hole;
  const inFinder = (row: number, col: number) =>
    (row < 7 && (col < 7 || col >= size - 7)) || (row >= size - 7 && col < 7);
  return data
    .flatMap((modules, row) => {
      // The original 250ms reveal: row travel plus a 58ms dot animation.
      const delay = Math.round((row / size) * (250 / 1.3));
      return modules.map((dark, col) =>
        dark && !inFinder(row, col) && !(inHole(row) && inHole(col))
          ? `<circle class="buzz-qr-cell-reveal" style="--buzz-qr-reveal-delay:${delay}ms" cx="${col}.5" cy="${row}.5" r="0.4"/>`
          : "",
      );
    })
    .join("");
}

function finders(size: number, ink: string, background: string): string {
  const corners = [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ] as const;
  return corners
    .map(
      ([x, y]) =>
        `<rect x="${x}" y="${y}" width="7" height="7" rx="2" fill="${ink}"/>` +
        `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="0.8" fill="${background}"/>` +
        `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.4" fill="${ink}"/>`,
    )
    .join("");
}

function logo(size: number, icon: string): string {
  const side = center(size) * 0.8;
  const at = (size - side) / 2;
  const box = `x="${at}" y="${at}" width="${side}" height="${side}"`;
  return (
    `<defs><clipPath id="logo"><rect ${box} rx="2"/></clipPath></defs>` +
    `<rect ${box} rx="2" fill="black"/>` +
    `<image href="${icon}" ${box} clip-path="url(#logo)"/>`
  );
}

let appIcon: Promise<string> | undefined;

/** The app icon inline, since an SVG shown as an image loads nothing else. */
export function iconData(path = "/app-icon.png"): Promise<string> {
  appIcon ??= fetch(path)
    .then((response) => response.blob())
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        }),
    );
  return appIcon;
}
