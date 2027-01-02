// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { CodeBlockProps } from "../../features/conversation/contracts";
import { apply } from "./index";

// What a tab of an older build finds once the server has dropped its files.
vi.mock("./OpenUIBlock", () => {
  throw new TypeError("Failed to fetch dynamically imported module");
});

afterEach(cleanup);

it("says that a card can't be shown, keeps its source and offers a reload, when its code doesn't arrive", async () => {
  let Fence: ComponentType<CodeBlockProps> | undefined;
  apply({
    conversation: {
      registerCodeBlock: (block: {
        component: ComponentType<CodeBlockProps>;
      }) => {
        Fence = block.component;
      },
    },
  } as unknown as Parameters<typeof apply>[0]);
  if (!Fence) throw new Error("The plugin registers no code block");
  render(<Fence code="root = Card([])" language="openui-lang" />);
  expect(await screen.findByRole("status")).toBeVisible();
  expect(screen.getByRole("button", { name: "Reload" })).toBeEnabled();
  expect(screen.getByText("root = Card([])")).toBeInTheDocument();
});
