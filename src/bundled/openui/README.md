# OpenUI cards

Draws [OpenUI Lang](https://www.openui.com) in messages as cards, tables, charts and forms, such as an agent's review
summary or a triage table.

## Getting started

1. When an agent or teammate posts a code block marked `openui-lang`, it appears as a card.
2. A button that replies shows the exact message first. It is posted in the thread, mentioning the author, only when
   you choose **Send**.
3. A button that opens a page shows the host when you hover it; only web addresses open.
4. **Copy code block** copies the source.

## What is drawn

The components of [OpenUI's own library](https://github.com/thesysdev/openui) (`@openuidev/react-ui`), which agents
write their cards for: cards and layout, text and markdown, tables, bar, line, area, pie, radar and scatter charts,
forms and buttons. They follow the app's light or dark mode and font. The language's variables and functions work, such
as a `Select` that filters a `Table`.

A block that names an unknown component, or has a part that breaks as it is drawn, says which part it could not draw
and keeps its source a click away. A card that cannot be shown at all, such as when the code that draws cards does not
arrive, says so and offers a reload. HTML and data queries are not drawn.

**Pictures are never loaded.** Anyone in a channel can post a block, and loading a picture from their address would tell
them who read it. `Image` components show their description, markdown pictures become links, and background pictures are
dropped.
