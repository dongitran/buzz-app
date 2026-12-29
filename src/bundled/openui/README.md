# OpenUI cards

Draws [OpenUI Lang](https://www.openui.com) in messages as cards, tables, charts and forms, such as an agent's review
summary or a triage table.

## Getting started

1. When an agent or teammate posts a code block marked `openui-lang`, it appears as a card.
2. A button that replies shows the exact message first. It is posted in the thread, mentioning the author, only when
   you choose **Send**.
3. A button that opens a page is an ordinary link; only web addresses open.
4. **Copy code block** copies the source.

## What is drawn

`Stack`, `Card`, `CardHeader`, `Callout`, `TextContent`, `Separator`, `Tag`, `TagBlock`, `Accordion`, `Tabs`, `Steps`,
`Table`, `OverviewCardBlock`, `Text`, `MetricIndicatorInline`, `BarChart`, `PieChart`, `Buttons`, `Button`, `Form`,
`FormControl`, `Input`, `TextArea`, `Select`, `RadioGroup` and `CheckBoxGroup`, with arguments in the order of the
[OpenUI component library](https://github.com/thesysdev/openui). The language's variables and functions work, such as
a `Select` that filters a `Table`.

A block that names anything else says which part it could not draw and keeps its source a click away. Images, HTML and
data queries are not drawn.
