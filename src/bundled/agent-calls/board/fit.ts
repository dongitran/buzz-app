/** Scales the drawing in the window of a call so that all of it is in sight,
 * down to the smallest size that can still be read. Below that it keeps that
 * size, and its place scrolls. */
import { type RefObject, useLayoutEffect } from "react";
import type { OnScreen } from "./surface";

/** Labels of 14 px stay about 10 px. */
const SMALLEST = 0.7;

type Size = Readonly<{ width: number; height: number }>;

export function fitScale(place: Size, drawing: Size): number {
  const known = [place, drawing].every(
    (size) => size.width > 0 && size.height > 0,
  );
  if (!known) return 1;
  const all = Math.min(
    1,
    place.width / drawing.width,
    place.height / drawing.height,
  );
  return Math.max(SMALLEST, all);
}

/** The room inside the padding of the place. */
function roomIn(place: HTMLElement): Size {
  const style = getComputedStyle(place);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return {
    width: place.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
    height: place.clientHeight - px(style.paddingTop) - px(style.paddingBottom),
  };
}

/** A diagram says how large it is, and its lines stay sharp at any size. */
function fitDiagram(picture: SVGElement, room: Size): void {
  const width = Number(picture.getAttribute("width"));
  const height = Number(picture.getAttribute("height"));
  if (!width || !height) return;
  picture.style.maxWidth = "none";
  picture.style.width = `${width * fitScale(room, { width, height })}px`;
}

/** A table or a chart is measured as it lies there, and shrunk as a whole. */
function fitBlock(block: HTMLElement, room: Size): void {
  block.style.zoom = "";
  const drawing = { width: block.scrollWidth, height: block.scrollHeight };
  const scale = fitScale(room, drawing);
  if (scale < 1) block.style.zoom = String(scale);
}

function fitInto(place: HTMLElement): void {
  const block = place.firstElementChild;
  if (!(block instanceof HTMLElement)) return;
  const picture = block.querySelector<SVGElement>("[data-diagram] > svg");
  if (picture) fitDiagram(picture, roomIn(place));
  else fitBlock(block, roomIn(place));
}

/** Fits again after each drawing, and when its place changes. */
export function useFit(
  surface: RefObject<HTMLDivElement | null>,
  onScreen: OnScreen | undefined,
  fit: boolean,
): void {
  useLayoutEffect(() => {
    const place = surface.current;
    if (!fit || !onScreen || !place) return;
    fitInto(place);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fitInto(place));
    observer.observe(place);
    return () => observer.disconnect();
  }, [surface, onScreen, fit]);
}
