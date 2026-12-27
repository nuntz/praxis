---
name: Praxis
description: Atelier, a calm, soft, exact look for a journal-centric task manager used many times a day.
colors:
  ground: "#ECEEF2"
  surface: "#FFFFFF"
  inset: "#F4F5F8"
  rule: "#D5D9E0"
  edge: "#7F8695"
  ink: "#1A1D23"
  muted: "#596070"
  warn: "#B42318"
  notice: "#FFF0CC"
  match: "#FFE58A"
  on-accent: "#FFFFFF"
  blue: "#2B55C4"
  blue-tint: "#E6ECFA"
  rust: "#A8480C"
  rust-tint: "#FAEBDD"
  teal: "#0E6B66"
  teal-tint: "#DFF1EF"
  plum: "#8A2F7E"
  plum-tint: "#F6E6F4"
  moss: "#4C6A14"
  moss-tint: "#EBF2DC"
  slate: "#4A5568"
  slate-tint: "#E9ECF1"
  ground-dark: "#0F1114"
  surface-dark: "#1B1E24"
  inset-dark: "#252931"
  rule-dark: "#3A3F4A"
  edge-dark: "#6C7382"
  ink-dark: "#EEF0F4"
  muted-dark: "#A3AAB8"
  warn-dark: "#FF9388"
  notice-dark: "#3B300F"
  match-dark: "#5C4A0E"
  on-accent-dark: "#14161B"
  blue-dark: "#9DB6FF"
  blue-tint-dark: "#1E2740"
  rust-dark: "#F2A766"
  rust-tint-dark: "#3A2616"
  teal-dark: "#6FD0C6"
  teal-tint-dark: "#12302E"
  plum-dark: "#E3A1DA"
  plum-tint-dark: "#361C33"
  moss-dark: "#B5D075"
  moss-tint-dark: "#232E10"
  slate-dark: "#B4BECF"
  slate-tint-dark: "#262B35"
typography:
  screen-title:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: "32px"
    letterSpacing: "-0.02em"
  wordmark:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: "28px"
    letterSpacing: "-0.02em"
  column-title:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: "26px"
    letterSpacing: "-0.01em"
  words:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: "26px"
  body-phone:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "23px"
  body:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "22px"
  row-title:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: "22px"
  button:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: "22px"
  label:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: "18px"
    letterSpacing: "0.01em"
  meta:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  caption:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "0.01em"
  code-block:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "22px"
rounded:
  radius-xs: "6px"
  radius-sm: "10px"
  radius-md: "14px"
  radius-lg: "20px"
  radius-pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "20px"
  panel-gap: "14px"
  panel-gap-wide: "20px"
  panel-inset: "20px"
  panel-inset-wide: "28px"
components:
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.on-accent}"
    typography: "{typography.button}"
    rounded: "{rounded.radius-pill}"
    padding: "0 20px"
    height: "40px"
  button-quiet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.radius-pill}"
    padding: "0 16px"
    height: "40px"
  button-text-act:
    textColor: "{colors.ink}"
    padding: "0"
  fold:
    textColor: "{colors.muted}"
    padding: "0"
  button-send-at-rest:
    textColor: "{colors.blue}"
    typography: "{typography.button}"
    rounded: "{rounded.radius-pill}"
    height: "40px"
  button-call:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.radius-pill}"
    padding: "0 18px 0 14px"
    height: "40px"
  button-release:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.radius-pill}"
    padding: "0 18px 0 14px"
    height: "40px"
  button-icon:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.radius-pill}"
    size: "40px"
  context-switcher:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.on-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.radius-pill}"
    padding: "0 12px 0 16px"
    height: "40px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-pill}"
    padding: "0 10px"
    height: "32px"
  chip-set:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-pill}"
    padding: "0 10px"
    height: "32px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius-lg}"
    padding: "{spacing.panel-inset}"
  composer:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.words}"
    rounded: "{rounded.radius-lg}"
    padding: "12px 12px 12px 16px"
  composer-conversation:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.body-phone}"
    rounded: "{rounded.radius-lg}"
    padding: "12px 12px 12px 16px"
  task-row:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink}"
    typography: "{typography.row-title}"
    rounded: "{rounded.radius-sm}"
    padding: "10px 12px"
  search-field:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink}"
    typography: "{typography.body-phone}"
    rounded: "{rounded.radius-pill}"
    padding: "0 6px 0 14px"
    height: "44px"
  mention:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.blue}"
    rounded: "{rounded.radius-sm}"
    padding: "2px 8px"
  reference:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-sm}"
    padding: "2px 8px"
  held-change:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-sm}"
    padding: "12px"
  message-from-person:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-lg}"
    padding: "8px 12px"
  tab-bar:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius-pill}"
    padding: "6px"
  tab-current:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.radius-pill}"
    height: "56px"
  jump-to-latest:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.radius-pill}"
    padding: "0 16px 0 12px"
    height: "40px"
---

# Design System: Praxis

The source of truth is code: `apps/pwa/src/design/tokens.ts` holds every colour, type style, space and radius, and the stylesheet is generated from it as custom properties (`--ground`, `--type-body`, `--space-3`, `--radius-md`). This file describes that system and the rules for using it. Where the two disagree, `tokens.ts` wins and this file is stale. The private Praxis design system artifact named in SPEC section 8.11 is what `tokens.ts` was written from.

The frontmatter lists each colour twice: the bare name is its light value, and `-dark` is the same token when the Device prefers dark. There is no theme switch, and no `-dark` token is ever used by name in code: the one custom property changes with `prefers-color-scheme`. Components in the frontmatter use Blue to stand for whichever accent the current Context has.

## Overview

**Creative North Star: "The Atelier"**

A workroom kept for one person. The walls are a cool tinted ground. The work sits on soft white panels with generous corners, and every tool in reach is round. Nothing is ornamental, because the person's own words are what the room is for. The Journal's words are set one step larger than the interface around them, and Markdown in them changes weight, indentation and face, and never takes the accent: only code and a table are set smaller, and only a quote, the third heading level, a list's markers and a table's header turn muted.

The mood is **calm, soft, exact**. Soft in form: pills, circles, 20px panel corners, tone instead of shadow. Exact in meaning: every state is said in words, every icon that stands alone has a name, and colour never carries a meaning by itself. Praxis is reached many times a day, so it is quiet. Things appear where they are needed, at once, and the only motion is a page sliding in as the person goes one level deeper, and a press fading back as it lifts.

The one expressive element is the **Context accent**. Each Context has one of six, and it marks where the person is about to write or decide: the Context switcher, both composers, a Held Change and a Mention. Everything else is neutral, so the accent always answers one question: which Context am I in?

**Key Characteristics:**
- Soft panels on a tinted ground: three peers side by side from 1800px, the Journal beside one side panel below it, three bottom tabs on a phone.
- One family, Figtree, with the Device's monospace for code only.
- Round controls: every button with a shape, switcher, chip, badge, search field and tab bar is a pill, and a Task's control is a circle.
- Flat by rule: depth comes from tone and hairlines, never from shadows.
- One accent per Context, from a fixed six, and nothing else takes it.
- Light and dark follow the Device, WCAG 2.2 AA in both.

## Colors

A cool, low-chroma neutral scale with six accents. Each accent is a deep shade for text and solids in light and a pale shade in dark, paired with a tint.

### Primary
The primary is **the current Context's accent**, one of six, set by wrapping a region in `.accent-<name>`, which defines `--accent` and `--accent-tint`:
- **Blue** (`blue`, tint `blue-tint`)
- **Rust** (`rust`, tint `rust-tint`)
- **Teal** (`teal`, tint `teal-tint`)
- **Plum** (`plum`, tint `plum-tint`)
- **Moss** (`moss`, tint `moss-tint`)
- **Slate** (`slate`, tint `slate-tint`)

An accent is used three ways. Solid, under `on-accent`, for the one primary button in a place, the Context switcher and badges. As text on `surface` or on its own tint, for a composer's label and a Mention. And as a tint ground, for a composer, a Held Change and a Mention.

### Neutral
- **Ground** (`ground`): the page behind the panels, the top bar, and the tone a row of Attention steps to while hovered.
- **Surface** (`surface`): a panel (Attention, the Journal, the Conversation), a card on the phone, the tab bar, a menu or picker.
- **Inset** (`inset`): what sits inside a panel: a Task row, the search field, a Reference, the current tab, the person's own Message, code. It always sits on `surface`.
- **Rule** (`rule`): a hairline border or divider, and the edge of a quiet button, a chip, a menu or a picker. When the Device asks for more contrast, it takes `muted`'s value, so every edge stands out at 3:1 or more.
- **Edge** (`edge`): the 1px inset ring round a field in Settings, on the first-Context screen and on an Entry's page, round a date field on a Task's or a Project's page, and round the fields in a chip's picker, the range's two days and the find field, so an empty field shows where it is, and the 1px line at the edge where a table or a code block in the words is cut, or where a Task's page cuts its Origin Entry's words, while more lies beyond, so a cut is never read as the whole. Held to 3:1 on `ground`, on `surface` and on `inset` in both themes by `apps/pwa/test/tokens.test.ts`, against the fill inside the ring and the tone round it, a phone's ground among them, where a `rule` hairline is not.
- **Ink** (`ink`): text on every neutral, on `notice` and on any tint. Also the app icon's tile, the focus ring, a chip that is set, and the Jump to latest pill.
- **Muted** (`muted`): secondary text (times, meta, notes, an inactive tab, a field's placeholder at full opacity on `surface` or `inset`) and the border of a Task's empty control.

### Signal
- **Warn** (`warn`): lateness (Overdue), and a refusal the screen shows in words (`.problem`, such as a Context that could not be made), as text on `surface` or `inset`, or on a hovered row's `ground` tone, always with words. Its one solid use is the End Call button, under `on-accent`. Nothing else takes it: a Project with no open Task is bold `ink`, and Delete on a record's page is `ink`, as Drop is, and as Discard on an Entry's page is.
- **Notice** (`notice`): the ground of a standing Notice's card, with `ink` on it, its link included. Nothing else takes it.
- **Match** (`match`): the mark on what a search matched, in an excerpt or a title, with `ink` at 600 on it. Nothing else takes it.
- **On-accent** (`on-accent`): text and icons on a solid accent, and the icon on End Call's solid `warn`.

### Named Rules
**The One Accent Rule.** Only the current Context's accent appears on the screen, and only where the person is about to write or decide: the switcher, both composers, the primary button, a Held Change, what a tap would bring in a comparison of words, a Mention, badges. A secondary action, a link, a heading or a selected state never takes it.

**The Words Not Colour Rule.** No state is shown by colour alone. Overdue is `warn` *and* the words "Overdue since …". A Context's swatch always sits beside its name. Red means late, or a refusal the person must read, and nothing else is red.

**The Pairing Rule.** Every text-on-ground pairing is held to 4.5:1 in both themes by `apps/pwa/test/tokens.test.ts`. A new pairing is added to that test before it ships.

## Typography

**Body Font:** Figtree Variable (with system-ui, sans-serif), shipped with the app.
**Mono Font:** the Device's own (ui-monospace, SF Mono, Menlo, Consolas), for code only.

**Character:** one geometric-humanist family carries the whole interface, with its weights doing the work a second family would: 700 for titles, buttons and labels, 500–600 for row titles and emphasis, 400 for reading.

### Hierarchy
- **Screen title** (700, 26px/32px, −0.02em): on a phone, Settings' heading over its list of sections, and a section's heading.
- **Wordmark** (700, 22px/28px, −0.02em): "Praxis" beside the mark in the top bar, from 720px up.
- **Column title** (700, 20px/26px, −0.01em): the head of each peer, in Settings from 720px up, "Settings" at the head of its list of sections and a section's heading, and on the first-Context screen, at every width, the heading of each of its two parts.
- **Words** (400, 17px/26px): an Entry's words, the person's own, one step larger than the interface, and an Entry found's excerpt. Also the size they are drafted at, in the Journal's composer at every width, so a draft wraps as the Entry it becomes, and edited at, on an Entry's page and in its editor.
- **Body on a phone** (400, 16px/23px): the base size below 720px, where it takes Body's place in each of Body's roles, and the Conversation's composer's text at every width, on the Words' 26px line, since a Message is set smaller than it, never larger.
- **Body** (400, 15px/22px): the interface's base on a desktop. From 720px up, a Message's words, the person's and the Agent's; a Notice's words, in the Conversation and in a standing Notice in Attention, the standing Notice's title at 700 at the same size; and the empty line of each column, Attention's "Nothing is open to act on." under its sections as the Journal's and the Conversation's centred in theirs. Below 720px each is Body on a phone.
- **Row title** (500, 15px/22px): a search hit's title, and a Task's at every width, in Attention, under its Entry and on its Entry's page, with no phone step.
- **Button** (700, 15px/22px): the word of every button with a shape. An act in text and a fold are 600, at their line's own size.
- **Label** (700, 13px/18px, +0.01em): a composer's label, a group heading in Settings, a chip, every badge but a tab's.
- **Meta** (400, 13px/18px): a time, an author, a Task's mark ("Due today" at 700 in `muted`, "Overdue" at 700 in `warn`, a Project's "Needs a next Task" at 700 in `ink`), and a note inside a section, a step smaller than a column's empty line, such as Due's "Nothing due today." or the weeks ahead's "Nothing is due or Deferred until …". On a record's page, what follows from a line is `meta` in `muted` inside that line: under an action's name, as Drop's, or under what is chosen and ending where it ends, as the next Occurrence's days under a Recurrence, never cut: it wraps between its clauses, then within one only where it is longer than the line, each day kept whole, and the line's icon and chevron are centred over it all. What is chosen is heard apart from it by the marks' comma, which is not drawn.
- **Caption** (600, 12px/16px, +0.01em): a day's label and, beside it, a heading over a list, both in `muted`: Attention's sections, the weeks ahead's days and the groups of what a search finds, a section's count beside its title at 400. Also a key cap (search's `/` and Esc, a composer's key), a tab's name and a tab's badge.
- **Code block** (400, 14px/22px, mono): code in an Entry's words.

### Named Rules
**The Browser's Size Rule.** Text follows the browser's own font size, which a person sets larger or smaller for every page: each style's size and line height is written in `rem`, its px here divided by 16, so at the browser's usual 16px it is drawn at exactly the px named here, and at 32px at twice them, its line in step. Everything else stays in px: spaces, radii, borders, panel widths, targets and breakpoints. Room given to larger gaps and corners would be taken from the words on a screen no wider than before, and a page zoomed grows them all anyway. A box round text is at least its height here and grows with its line past that, never cutting it.

**The Words Lead Rule.** An Entry's words are always the largest running text on the screen (17px). Markdown inside them changes weight, indentation and face, and never takes the accent. A heading, a list and a quote keep the words' size; only code and a table are set smaller, so a line of code or a row fits the column: inline code at 0.88em, a code block in `code block`, a table in `body` with its header in `label`. Its one colour is `muted`, for a quote, the third heading level, a list's markers and a table's header.

**The Tracking Rule.** Tracking follows size: the titles and the wordmark are drawn tighter, the reading sizes at none, and Label and Caption opened up 0.01em, since Figtree has none of a system face's own tracking for small sizes. A style's tracking is its `--tracking-<name>`, set beside its `font`, which cannot carry it.

**The One Family Rule.** Figtree is the only typeface. A second family never comes in for headings or emphasis. Monospace is for code, never for numbers or labels. Tabular figures serve the time on a Call and the count in a badge, the Attention tabs'.

## Layout

The main screen is three peers on the ground, none hosting the others (SPEC section 8.1). The Journal is flexible at every width, and what stands beside it follows the window between two limits:

- **1800px and up:** three panels in a row: Attention and the Conversation each 26% of the window, from 420px to 560px, the Journal between them. In a window wider than 2160px the screen stops growing, at 2120px, where the two reach 560px, and stands in the middle of the ground, its top bar and Settings on the same edges.
- **1024px to 1799px:** the Journal, and one side panel on its right, 34% of the window, from 420px to 560px, that shows Attention or the Conversation, chosen by its tabs (below).
- **720px to 1023px:** the Journal and the side panel, up to 360px and never wider than the Journal.

Between the panels and around the window is `panel-gap`, 14px, and from 1024px up `panel-gap-wide`, 20px; below 1024px the Journal so keeps its width of text, about 326px at 768px.
- **Phone (below 720px):** one peer at a time, edge to edge on the ground, with three tabs in a pill at the bottom. The side gutter is `space-4` (16px), and the base text is 16px.

From 720px up the Journal's words keep to one column of at most 680px, centred in its panel: its header, its day captions and their hairlines, its Entries and their toolbars, the search's chips, pickers and hits, Jump to latest and the composer. Below a panel 736px wide the column is the panel's, less its inset: 326px at 768px, 488px at 1024px. From 1280px it is 680px. All of it starts and ends on the column's own edges: an Entry's time, its words, its Task rows and its toolbar's end, a day's caption, and an Entry found, line up with the title above them and the composer below. Only the `inset` under an Entry hovered or focused, in the Journal or among what a search found, reaches past them, by `space-3` on either side, within the panel's inset; an Unsent Entry's dashed box, always drawn, keeps to the column as the composer does. The header's edge, drawn while the column is scrolled, stays the panel's width, and an Entry's page still covers the whole panel, its contents in the same column.

A panel's header, content and composer share one inset, `panel-inset` (20px), and from 1024px up `panel-inset-wide` (28px), so their left edges line up. While a column's content is scrolled away from its top, the header has an edge: a `rule` hairline the width of the column where what scrolls is cut, under the header, or under what stands beneath it, such as the search's chips. At the top it has none. Settings draws none: a section's heading scrolls away with what is under it. Attention's said line takes no room: while it says something it is drawn over the list's top on `surface`, with a `rule` hairline under it. It is a border, never a shadow, a blur or a gradient. The line is never cut: a word longer than it breaks, and a next Occurrence's days are each kept whole. A change refused from the column is said there too, so the row just pressed never moves. Late refusals stand under what it says, `space-2` apart, each ending in its own Try again as an act in text, no two targets over each other. The line is never taller than 60% of the column: what it says past that scrolls inside it, so rows of the list stay in view under it, and each Try again and each row can be reached. On a page they stand the same way under its Back, in the red a page's own refusal takes. A read that fails is said in the list's flow above the sections. Inside a panel, sections are `space-4` apart, Task rows `space-1`, and controls `space-2` from their neighbours. Settings is a screen of its own, its column of groups no wider than 720px. Its list of sections is a panel, its contents on the `panel-inset`, 28px from 1024px. Its section is no panel: it is a column on the ground, its edge `panel-gap` from the list as one panel is from the next, 20px from 1024px, and its heading, its note, each group's heading and each group's box start on that edge, as Attention's title and its rows share one on a phone; a row's words are inside its box. The section's heading and the list's "Settings" sit on the line a column title does on the main screen, so Settings' two columns and the main screen's start on one line. On a phone all of it is on the `space-4` gutter. Pages pushed inside Attention (a Task's or Project's page) cover the whole column, header and all; in the side panel they cover it below its tabs.

The Journal and the Conversation keep time order, oldest first, and open at their newest, just above the composer. A day is a `caption` label in `muted` with a `rule` hairline running to the column's edge, in the Journal the edge of its column of words, where the Entries' hairlines end. In the Journal a day's caption stays at the column's top while its day is in view, drawn over the Entries scrolled under it on the column's own tone (`surface` in a panel, the ground on a phone), so nothing moves, until the next day's comes up over it. With nothing in it, each says so in one line in `muted`, centred in the column; under the Journal's, `space-2` below it in `meta`, a line says what the first Entry's words can hold. Under the search open on a screen too short for both, with no earlier Entries left to show, each of the Journal's two shows whole or not at all, never cut, and the column does not scroll.

**The Newest Beside the Composer Rule.** Where the person types is the bottom of the column, and the newest is just above it. Never invert a column or put a composer at the top.

**The One Line Rule.** Text kept on one line is bounded or never longer than its box, at a large text size too: twice the screen's own size on a 320px phone. Bounded, it is cut with an ellipsis, as a chip's words, or held to a width; never longer, it is a short word or two whose box makes room for it, as Record beside its icon, or it stays inside a box that scrolls, as a table's header cells. Anything else wraps where it would run past: a skip link wraps, the Release button and Jump to latest wrap but never before their dot, an Entry's page puts Save on a line of its own before its heading is squeezed, and Attention's mark goes under its title. `lint/nowrap-bounded.test.ts` holds each rule that keeps text on one line to a bound, or to a reason it needs none.

**The Larger Text Rule.** Where larger text leaves no room for two things on one line, the second goes under the first, at the line's end, rather than shrink to a sliver or run past the panel: the Call button under the Conversation's title, and on a Task's or Project's page what is chosen under its line's name, once it would have less than 5em beside it. The field of a Task's date in the Journal goes under its name, and the 32px before them, where the Task's title starts, gives way only as far as the day needs to be whole. A word of a Settings heading wider than a phone's column breaks in it.

**The 44px Rule.** It follows the finger. On a touch screen, at any width, every touch target is at least 44px, and on a phone too: buttons, icon buttons, the switcher, an Entry's Edited mark and its Held Change mark, the field that adds a Task on an Entry's page, a Task's label, a Task's dates, the search's time range's From and To fields, a standing Notice's link, and the Conversation's and the search's "Raise the cap in settings" (each target grown round its text, which stays where it is). A link within a line of text keeps the line's height, as WCAG 2.5.8 allows a target in a sentence: a link in an Entry's words, and the Entry its "Follows up" line names. A link in a list of links is not in a line of text, so each of an Entry's Follow-ups is a 44px target, and so is each change's link in a Run's fold and in Changes, on a line of its own. A phone held sideways is wider than 720px, so it takes the in-between layout with these targets: the layout still changes by width. With a mouse or a trackpad alone, a desktop's controls are 40px, or 36px for a row's own icon button. A Task's round control is a 36px target with a mouse, its circle where it sits, and a link on a line of its own, such as a standing Notice's, "From its Entry" or an Entry's Follow-up, is 40px grown round its line, as an Entry's Held Change mark is. An act in text and a fold keep their look and their line of text, and their target is 40px with a mouse, grown round their line, so nothing moves. An act that ends a line of text is grown so on a touch screen too, to 44px, and `space-2` past each end, so a word as short as Hide is as wide as a finger needs and the line it ends is no taller for it. Where two such targets would overlap, on neighbouring lines or beside another control, the gap between them grows instead, as it does between Close in meaning's fold and the first Entry it shows, and as the line of an image not loaded yet keeps the room its Show image grows, since such lines may follow one another.

## Elevation & Depth

Praxis is flat, by rule. Depth is told by tone: the `ground` behind, a `surface` panel on it, an `inset` row inside the panel. A `rule` hairline gives an edge where tone alone is not enough: a menu, a picker, the context list. `box-shadow` appears only as a ring, never as a cast shadow: the `surface` ring that lifts the Call's dot off its tint, and the 1px inset `edge` ring round a field on an Entry's page, in Settings and on the first-Context screen, round a date field on a record's page, round the Move form's choice of Context, and round the fields in a chip's picker, the range's two days and the find field, which the focus turns to a 2px `ink` one where a row holds the field.

**The Flat Rule.** No drop shadows, no blur, no glow, no gradients for depth. If something must stand above what is under it, it takes `surface` and a `rule` hairline.

## Shapes

Round throughout, in five radii:
- **Extra small** (6px, `radius-xs`): a key cap (search's `/` and Esc, a composer's key) and a mark on words (a search's mark, a comparison's inserted words).
- **Small** (10px, `radius-sm`): a Task row, a Mention or Reference, a box inside a card, a Held Change, code in an Entry's words.
- **Medium** (14px, `radius-md`): a card, a menu, a picker, an Entry hovered on a desktop, an Entry's card on a phone, an Unsent Entry's box.
- **Large** (20px, `radius-lg`): a panel, a composer, the person's own Message, a Call's bar.
- **Pill** (999px, `radius-pill`): every button with a shape, the Context switcher, badges, chips, the search field, the tab bar and its tabs. A Task's control, a swatch and the Call's dot are full circles.

Two shapes stand outside them: the app icon's tile, 32px with a 9px corner, in proportion to the icon, and tabs on a line each, the side panel's on two and a phone's on three, whose corners follow the round of the tab inside them.

**The Round Controls Rule.** Anything pressable with a shape is a pill or a circle; a link, a fold and an act in text are words, with none, but for The weeks ahead, a fold drawn as a pill. A square button, or a checkbox drawn as a square, never appears. A switch is a 46×28 pill, never a checkbox.

## Components

The controls are **soft and certain**: round and gentle in form, with one solid accent for the one primary act in a place, and everything else quiet.

### Buttons
- **Shape:** a pill (999px), 40px high on a desktop and 44px on a phone, with its icon and word `space-2` apart.
- **Primary:** the solid accent with `on-accent` text, 20px each side. The Journal's **Record** is a pill with the check icon and its word, 16px each side, as an Entry's page's Save is. The Conversation's **Send** is a 40px round button (44px on a phone) with the arrow-up icon.
- **A send with nothing to send:** while its composer is empty, Record or Send is the accent's icon (and Record's word) on the composer's tint, at full opacity with no fill of its own, and is still disabled, so it is announced as unavailable. It is at rest, not broken, so it is never washed out. With something to send it turns the solid accent.
- **Call:** a `surface` pill with a `rule` edge, the Lucide `phone` icon and the word "Call" in `ink` at 700, at the button's height, the word kept on a phone. It is the Conversation's rarest act, so it never takes the accent from its Send. While a Call is set up it says "Starting…" at full strength and is busy, not disabled: it is at work, not broken, so it is never washed out, and a press does nothing.
- **Quiet:** a `surface` pill with a `rule` edge, its word in `ink` at 700, `space-4` in at each side, at the button's height: the Call button's drawing without its icon. It is every secondary action that stands on its own, such as Cancel, Try again, Restore this Version or Done, because nothing but the primary takes the accent. Its edge draws it on `surface` as on `ground`, `inset` and the accent's tint. Hovered it turns `inset`, or `ground` where it sits on `inset` and anywhere in an Entry, which turns `inset` under the pointer, and the Call and Release buttons with it.
- **Act in text:** words in `ink` at 600, underlined 3px below, with no fill. It is an act that ends a line of text, such as Reopen after what was done, or the lesser one of a group, such as Save this Run's transcript, under Try again or at the end of a Run's fold, or the Trash's Remove for good beside Restore, or it ends a line that stands for something, such as Show image. It takes the size and the line of the words it ends, or `meta` on a line of its own where its place says so, and a line it ends is at 400, so the act is the bold word in it. Hovered, its underline thickens to 2px, which moves nothing. An act that stands on its own takes the pill instead, but for two places: Add on an Entry's page, beside the field it sends, and Copy and Discard under an Entry that was not accepted.
- **Fold:** what opens more in place is words in `meta` at 600 in `muted`, with no fill and no underline, then a `muted` Lucide chevron at 14px, down while it is shut and up once it is open: an Entry's Edited mark, Close in meaning's "Show N Entries", a Comparison's unchanged lines and a Run's "1 tool used". "The weeks ahead" is one in `ink`, with its calendar icon before it, since it stands beside a `muted` heading, and the one fold with a shape: it is inset by `space-3` as a pill is, filled while it is open, and its focus outline is the pill's. Where the words are the record itself, as a rule's Effects in Changes and what went with an item in the Trash, they keep the type and the colour of the lines beside them, the chevron after them all the same. Hovered, its words and its chevron turn `ink`. An underline never marks a fold: it goes somewhere or does something, where a fold opens here.
- **Icon button:** a 40px circle (44px on a phone), `surface` with a `muted` icon. Used alone only on a well-known action (Edit, Add a Task, Follow up, Dates, Send, Search, Close, More), with an accessible name and a tooltip. Any other action, such as Mark Standing, is a word in a menu.
- **Jump to latest:** an `ink` pill with `surface` text in `button` type, the arrow-down icon and a count, centred above the composer, at the button's height: 40px with a mouse, 44px on a touch screen. It is one line up to its column's width less `space-4` each side, and past that wraps, never before its dot.
- **End Call:** a 60px circle of solid `warn` under `on-accent`, the phone icon turned 135°, its word underneath. Mute beside it is the same circle on `inset` with the Lucide `mic` icon; muted, it turns `ink` under `surface` with `mic-off`, and keeps its word, since the Call bar says "Muted". On a phone each is a 72px circle, and Mute's is `surface`, since `inset` would not show on the ground.
- **Disabled:** 50% opacity, for every control but a composer's send with nothing to send and the Call button while it starts. A Call that cannot start stays focusable and says why in `meta` under it, since a touch screen has no tooltip.
- **Pressed:** a button, a link, a disclosure or a picker's choice that can be pressed is dimmed to 70% the moment the press lands, and back over 160ms on `ease-out` once it lifts, as a native control answers a finger; with reduced motion, back at once. A link that is a row, such as a section of Settings or an Attention row's open button, takes the tone it takes when hovered while pressed, instead of dimming. A Task's round control is a button, drawn as a circle, and dims as one. The browser's grey tap box is never drawn.
- **Focus:** a 2px `ink` outline, 2px off, on everything, or inside a line whose box would cut it, as a line of Changes. Where a target is grown round its words, as an act in text's and a fold's are, the outline is round the words, not the target, but for The weeks ahead's.

### Chips
- **Style:** a 32px pill (44px on a phone), `surface` with a `rule` border, `label` type at 600 in `ink`, with its end (a chevron or ×) in `muted`. A chip is one line: what it holds is cut with an ellipsis past 240px, or on a phone past 60% of its row, and its icon and its end never shrink.
- **State:** once set, it turns solid `ink` with `surface` text. It never takes the accent. Its picker is a `surface` box with `radius-md` and a `rule` border, whose choices sit on `inset` when hovered, focused or highlighted, the highlighted one ringed in `ink` as the composer's is. It opens inside its column, from the chip's end where it would run past the column's, and is never wider than the column. The Author's picker is as wide as its longest name, from 220px up to the column. On a phone, where the row scrolls sideways, each edge a chip lies past fades over the gutter and as far again, and fades no more once the row is scrolled to it; an open picker is never faded. The row keeps room above and below its chips for a chip's focus outline, so its scroll never clips it. Once a chip is set or lifted, the row is back at its start.

### Menus
A menu is one list, a `surface` box with `radius-md` and a `rule` border, its items rows at `radius-sm`, in `row-title` on `inset` when hovered or focused, a name that wraps keeping its row. A `rule` hairline, across the menu, sets apart the actions that take a record away from where it is, as Move and Delete in an Entry's menu, on a phone and behind More on a desktop. The hairline is drawn and not heard: the menu's items and their order are the same to a screen reader, and the arrow keys pass over it.

The Release button's box, which asks before a reload would lose something, is drawn as a menu is and opened under the button: a `surface` box with `radius-md` and a `rule` border, 16px in, at most 360px wide. Its first line, which names it, is `body` at 700; each thing at stake follows on a line of its own in `body`, and the line saying the Journal and Attention go with no network in `muted`. Its actions end it: "Not yet", a quiet button, and, `space-3` after it, "Lose them and reload" or "End and reload", an `ink` pill as an Entry's page's Discard is, never red.

### Cards / Containers
- **Panel:** `surface` on `ground`, `radius-lg`, with a `panel-inset` (20px, 28px from 1024px) and a `column-title` head.
- **Entry:** from 720px up, Entries are parted by `rule` hairlines with no box, their ends square. The one hovered or focused sits on `inset` with `radius-md`, `space-3` past the column on either side (Layout), and its Task rows, its References, its inline code, its code blocks and its Move form turn `surface` so they stay one step off it. Where there is a pointer, its toolbar sits at its top right, ending where the column does from 720px up, drawn over it and never over its marks: the top line keeps the toolbar's width clear at its end at all times, so the marks wrap before it and nothing moves as it shows; and on an Entry taller than the column it stays in view under the day's caption while the Entry fills the column, never leaving the Entry; on a phone the "…" button stays in the Entry's head. On a phone, each Entry is a `surface` card with `radius-md` on `ground`, `space-2` apart. Its time and its marks are centred on their line, each line of them where they wrap, so on a phone the time lines up with the 44px button at the line's end. The edited mark starts at the left as text does: "Edited by" a long name wraps from the start of its line, kept whole, never centred as a button's words are. An Entry found in search is spaced and lined up as an Entry is at each width, `space-4` by `space-3` from 720px up, its words on the column's edge, and `space-3` by `space-4` on a phone, its time `space-2` over its words, so they wrap where they do once it is opened. An Unsent Entry is boxed by a dashed `rule` hairline with `radius-md`, in place of the hairlines that part the others, and its time is followed by Unsent in `ink` at 600. The Entry the composer follows up is marked so beside its time, "Being followed up" in `meta` `ink` at 600, as the Standing mark is, and nothing else of it changes. An Entry is shown whole in the Journal, never folded, whatever its length.
- **Held Change:** the accent's tint with `radius-sm` and 12px padding: a bold title, who asked and when in `meta`, the comparison of its words in a `surface` box with `radius-sm`, and its actions in a row. Made, cancelled or lapsed, a `meta` line in `muted` takes its place.
- **Comparison:** the words now set against the words a tap brings, as typed, for a Version and a Held Change. What goes is struck in `muted`. What comes is `ink` at 600 on the accent's tint, never underlined, since an underline marks an act in text or a link, with a space between it and what went before it. Neither what goes nor what comes begins or ends with a space, but a line break at its edge, a line split, is struck or marked with it, and a change of spacing alone, a space doubled, is struck and marked as words are. Each says "removed" or "added" to a screen reader. An unchanged stretch of more than three lines folds into "… 12 lines unchanged …", a fold on a line of its own, so it never runs into the words beside it, which opens it in place.
- **Standing Notice:** a card on `notice` with `radius-md`, in Attention above its sections. The Lucide `info` icon sits beside a bold title of a few words ("Spend cap reached", "Brief not run"), set at the size of the words under it. The words follow in `ink`, then the underlined link to the section of Settings that deals with it, where there is one. The card is a status named by its title.
- **A Notice in the Conversation:** a `rule`-bordered box with `radius-lg`, its words in `muted`. One sits under the person's Message whose Run failed, outside its bubble and aligned to its right edge, with Try again as a quiet button and the way to save the Run's transcript after it in `meta`. Others stand in the Conversation's foot: no key, a model with no price, a Conversation that cannot be opened, no network, the cap reached (with its link), and a Call ended.

### Inputs / Fields
- **Composer:** the accent's tint, a 1.5px accent border, `radius-lg`. Its `label` sits in the accent above the words and names the Context, "In <Context>" in the Journal and "To the Agent in <Context>" in the Conversation, at every width, while the field is named in full, "Record an Entry in <Context>" and "Message the Agent in <Context>". Its words are `words` in the Journal, at every width, and `body on a phone` in the Conversation, both on the Words' 26px line, and on a touch screen neither is under 16px, which keeps the page from zooming, at any font size of the browser's. At rest it is one line, its label where the words will go and its send at its end. A Follow-up's line, "Following up “<summary>”", and an aim's, "Next Task for <Project>", are each one line in `meta` `ink`, cut with an ellipsis, with their button on the same line and the button goes under its words where both cannot share the line, so a long summary or Project never takes the room the field grows into. While the draft holds a pick, a line under the field names what it will link, "Links @<name>, #<name>", one line in `meta`, cut with an ellipsis. A label too long for its line is cut short with an ellipsis, which takes the end of a long name and never the whole of it; the send never is, and Record keeps its icon and its word at every width. Focused, it opens to two lines at once, with no animation, and takes a 2px accent outline 2px off. Its box focused, as Escape leaves the words, the outline is the `ink` focus ring any focused control takes, so the box is told from the words having the caret. Open, the field takes the composer's whole width, so a draft wraps much as the Entry it becomes, and the send takes a row of its own under the field, at its end. As the words run past two lines it grows with them, a line at a time and with no animation, up to 40% of its column's height, and then scrolls within itself. On a phone that is 40% of the column as shown, above the on-screen keyboard, so the composer never covers the column. Its `@` and `#` pickers never take the field out of the column: past the room above the composer, the choices scroll within the picker, the highlighted one kept in view. A picker that offers nothing at all says so where its choices would be, in the picker's own box, one line of `meta` in `muted`. In its `@` and `#` pickers, as in every picker typed into, the highlighted choice has a 2px `ink` ring drawn inside it beside its tint: the focus stays in the field, so the ring is the one mark of what Enter picks, and a tint alone is too faint to be.
- **Search field:** a 44px `inset` pill with a `muted` search icon, from 1024px 300px wide at the end of the Journal's header where it has room, so its placeholder within a Project is whole beside the Esc key cap. From 720px to 1023px it is always on a line of its own under the Journal's title, `space-3` below, as wide as the column, whether or not a search is in use, so it never moves. Where there is hover, as a composer's key cap, so never on a phone or a touch screen, while the search asks something, an "Esc" key cap drawn as the `/` one shows where the `/` key cap sits while the field is empty, focused or not, and after the clear button once it holds words; the `/` shows only while nothing is asked. Offline neither shows, as the field is dimmed. Both caps are hidden from a screen reader, the field's name saying its keys (`aria-keyshortcuts`). Focused, its 1.5px border turns `ink`, and the 2px `ink` outline is drawn 2px off round the whole field, as its input draws none. The search's box focused, as Escape leaves the field with nothing asked, the same outline is drawn round the field, all that is shown of the box, with its border left as it is at rest, so the box is told from the field having the caret. The browser's clear button is hidden for the screen's own. While a newer search is out, what is shown for the one before is dimmed and busy, its words `muted` and what matched unmarked, never by an opacity that would take them under 4.5:1, and after 300ms with no answer the status says "Searching…" in `meta` `muted`. A newer search that failed leaves it dimmed and busy, or dimmed alone once the tool refused it, the status empty, with the red problem line saying why. The note under the empty field starts where the chips and the count do, and none of search's notes and lines ends on one word (`text-wrap: pretty`). Close in meaning's "Show N Entries" is a fold, on `ground` on a phone too, never a pill, and the group's `rule` hairline is drawn only with a group above it.
- **Date field:** a `surface` field with a `rule` border and `radius-sm`, in a Task's row. On a Task's or a Project's page, it is edged by the 1px inset ring in `edge`, as a field on an Entry's page is. With no day in it, its placeholder ("dd/mm/yyyy", or the locale's) is `muted` until it is typed in.
- **Time zone field:** a field as its neighbours are, holding the zone's IANA name. Typed in, a picker opens under it in the flow, never over the rows below, since a Settings box clips what is drawn over it: each zone's name, broken only after a slash or before its current name, with its offset now ("UTC+09:00") at the row's end in `meta` `muted`, the highlighted one on `inset` and ringed in `ink` as the composer's is, scrolling within itself past 16rem.
- **An Entry's page:** over the whole Journal column, as a Task's page is over Attention. From 720px up it is `surface`, its words' field and its Tasks on `inset`; on a phone it sits on `ground`, as a Task's page does there, and its parts on `surface`: the words' field, its Tasks, and the question asked before leaving. Its header holds Back, its heading in `meta` `muted`, the day as a Task's mark gives it then the time, "28 Nov, 4:00 PM", and Save, the page's one primary. The heading is never narrower than its longest word or its Edited mark: short of that, as at a large text size, Save takes a line of its own under them, at its end. Neither the header nor the question asked before leaving is squeezed: where the two leave the page no room, as on a phone's side at a large text size, the page itself scrolls to both. The field that adds a Task is a `surface` row with a dashed control, and its Add an act in text, so Enter or Add adds one and Save keeps the accent. Both fields are edged by a 1px inset ring in `edge`. Discard them, asked before leaving with words not saved or a Task not added, is an `ink` pill with `surface` words, 40px high (44px on a touch screen), never `warn`. Its one column shrinks to fit, so nothing on the page runs past it at 320px. The field that adds a Task cuts its placeholder with an ellipsis where it would run past the field. Its hints end on no word alone (`text-wrap: pretty`), as search's notes do.
- **Settings field:** a field or a select in Settings or on the first-Context screen, `radius-sm`, 40px high on a desktop and 44px on a phone, on `inset` in a row and `surface` elsewhere, edged by a 1px inset ring in `edge`.
- **Switch:** a 46×28 pill (50×30 on a phone, its knob 24px), `muted` when off and accent when on, its knob `surface` 3px in from either end. The knob slides in 150ms on `ease-out` only when motion is allowed.

### Navigation
- **Top bar:** on `ground`, 52px high (60px on a phone): the mark and wordmark, then the Context switcher, and Settings as an icon button at the far end, both ends `space-3` in from the panels' edges from 720px up. On a phone it shows the mark alone, still named "Praxis", and the switcher takes the width, its name cut with an ellipsis; Settings never shrinks from its 44px circle. Search belongs to the Journal: a field in its header, or a button on a phone. The mark (and wordmark) and the Context switcher hold one place on every screen that has the top bar, whatever the Context's name; a long name is cut sooner in Settings, by as much as Done, and from 720px "Esc closes" before it, are wider than the gear. In Settings the bar is the main screen's, the gear's place taken by Done, a quiet button (`button-quiet`) that leaves Settings, with "Esc closes" before it in `meta` `muted` from 720px up. Settings' own title, a "Back to" naming the Context and the way back to its list of sections are never in the bar.
- **Release button:** drawn from the Call button's own style, never redrawn: a `surface` pill with a `rule` edge, the Lucide `refresh-cw` icon and "New Release · Reload" in `ink` at 700, its dot in `muted` at 400, never the accent, since it is no primary act; 40px with a mouse, 44px on a touch screen. From 1200px up it sits in the top bar just before Settings, or before Done in Settings. Below 1200px it takes a line of its own under the top bar, at its own width and with its full words, as "On a Call" does, wrapping after its dot only where they would run past the screen, so the switcher keeps its name: the bar's first line keeps its height, so nothing on it moves as the line appears. Reloading, it reads "Reloading…" at full strength and busy, as Call's "Starting…" does, never washed out. It has no dismiss.
- **Side panel tabs:** from 720px to 1799px, at the side panel's head in its column title's place, the phone's tabs side by side in one `surface` pill with a `rule` edge: "Attention" with the Lucide `inbox`, its unread dot at the icon's shoulder and its count, and "Agent" with `message-circle`, its unread dot at the same shoulder and the Call's mark at its other, as on a phone. Attention's dot shows while a late refusal came with Attention not shown, and goes once it is shown; the tab's name then ends ", change refused", after its count. The Agent's shows while a Brief or a Review is unread, or an answer, or a failed Run's Notice, came while the Agent tab was not shown, and goes once it is shown; it is said in words with the tab's name, which says which of a Brief and a Review is unread, as "Agent Brief unread", and "Agent, unread" where only an answer or a Notice is unseen, never by its colour alone. It shows too for a Message not sent while the tab was not shown, and goes once it is shown; the name then says so, "Agent, Message not sent", as SPEC section 8.5 gives it. The current tab sits on `inset` in `ink` at 700, the other in `muted` at 600. No accent, no shadow, and nothing animates or moves on a switch: a tab's name keeps the width it has at 700 whichever tab is current. 40px high with a mouse, 44px on a touch screen. They are two buttons with `aria-current`, as the phone's are, and the column titles stay headings for a screen reader, drawn nothing. From 720px to 1023px the pill spans the panel's line in two equal tabs, unequal from a count of 100 where that needs more than its half, and the Call button takes a line of its own under them, `space-3` below, ending where the pill ends. There a tab is at least `space-1` in at either end. From 1024px the pill is as wide as its tabs, and the Call button sits on its line, at the panel's end. A tab is `space-2` in before its icon and after its last word or count, and the button at least `space-2` from the pill, at every width from 1024px, so a count of 1,000 fits beside the button and nothing in the pill shifts as the window grows. Beside the tabs, while a Call starts, "Starting…" stands without its icon, 10px in at either end, where "Call" is 14px in before its icon and 18px after its word. During a Call the Call's bar takes a line of its own under the tabs at every width, `space-2` below, its full width, since its words never fit beside them. Neither moves as Attention's count changes. Where the text is too large for the tabs and the Call button on one line, with room kept for "Starting…", the button takes its own line under them at any width. Where the text is too large for both tabs on one line of the panel, the pill is two lines, one tab on each, their icons in line, with every word, the count, the dot and the Call's mark kept, its corners as round as a tab's end; it is decided from the text's size and the panel's width, with room kept for a count of 1,000, never from the count itself, so a count that changes never turns one line into two.
- **Context switcher:** a pill of the current Context's solid accent with its name at 600. It opens a `surface` list where each Context is its swatch beside its name, and the current one sits on `inset` at 600, the Lucide `check` in `ink` at the end of its first line, drawn and not heard, since the list already says which one is chosen.
- **Phone tabs:** a `surface` pill below the content, 16px in from each side, holding Attention (inbox), the Journal (book-open) and the Agent (message-circle). Each tab is 56px high with its icon over its `caption` name, and its count or unread dot at the icon's shoulder; a count too wide for the rest of its tab, as 1,000 is at 320px, moves back over the icon and stays inside the tab. Attention's dot is at its icon's other shoulder, the start one, count or no count, since the count has the end one; the Agent's is at the end one. The Journal's is at the end one too, shown while a late refusal of the Journal's, or of an Entry's page kept there, came with the Journal not shown. The dot means, and is named, as on the side panel's tabs. The current tab sits on `inset` in `ink` at 700. The others are `muted`. Each is a third of the pill, or wider where larger text makes its name need it. Where the text is too large for the three names on one line, as at 32px on a 320px phone, each tab takes a line of its own, 44px at least, its icon before its name and its count after it, as the side panel's do, Attention's dot then at the end shoulder too; the text's size and the pill's width decide it, never the count.
- **Settings:** from 720px up, a `surface` panel of sections headed "Settings" in `column-title`, in two groups, the Context's under its accent dot and the Deployment's, with the section shown on `inset` in `ink` at 700, its icon too: a selected state never takes the accent. A section's notes keep to 65 characters a line. In a row of Settings, a control that does not fit beside its words goes under them and starts where they start, the time zone field across the whole row. A switch stays beside its words. On a phone a Connection's Reading only, its words and its switch together, goes under the Connection's words with its More. On a phone, "Settings" heads the same groups as rows with an icon, a `muted` value and a chevron; a section opens with a header of its own, as a Task's page does, holding "‹ Settings", the way back to the list, over its heading.

### Task row
The most repeated object in Praxis. An `inset` row with `radius-sm`, 10px by 12px: a 20px circle control with a 2px `muted` border (once Finished, its border `ink` and filled with an `ink` dot), the title in `row-title`, and the calendar icon button at the end of that first line, never the word. Under its Entry and on the Entry's page its marks in `meta` go together on the line under the title, from where the title starts, so the button never takes a line of its own. Each state that holds is its own mark in words, drawn apart by the gap and heard apart by a comma that is not drawn, with nothing after the last. A hit's line in search, which runs its time and marks together parted by dots, keeps each whole as the gap does: each part, a time, an Author, a state, a count, a Due Date, Attention's flag or a mark naming someone, moves to the next line entire, the dot that parts it from the next ending it, so the line wraps after a dot and never before one. Only a part longer than a line, as a long name or the flag at a large text size, wraps within itself, a name with no space in it too, so nothing runs past the card. Waiting names the first thing waited on, then "and 2 more" for the rest, a number even when it is 1; the full list is on the Task's page. A mark gives a day as "3 Dec", and "3 Dec 2027" only for another year, the same in Attention, the Journal, search and the pages, whatever the Device's locale; a date field keeps the browser's own picker. Due today is bold in `muted`, Overdue bold in `warn`, and a closed Task's title turns `muted`. In Attention's one-line rows on a phone the control is a 44px target, its 20px circle drawn at the centre, and the row's open button begins where it ends; a Task found in search draws the same circle, on a 44px target on a phone. Under its Entry in the Journal the title opens its page in Attention and the control alone finishes it: the control a target of its own, 44px on a touch screen with its circle where it sat, the title's target beginning where it ends and filling the row's height, drawn as the title, underlined while a pointer hovers it. On an Entry's page the control is the same target of its own, and the title is only shown: a tap on a title never finishes a Task.

The weeks ahead, inside Attention, draws its Tasks as Attention's one-line rows, not as the Journal's: the round control, the title and one mark at the row's end, with no calendar button, no chevron and no hover step, since such a row opens no page. An Occurrence still to come is the same row with no control, its title where a Task's starts, "Not made yet" as its mark, boxed by a dashed `rule` hairline on no fill. A Task's row there leads with "Due" or "Deferred until", the date that puts it on its day, with no day, and keeps it as a one-word state is kept. Each day is headed as the Journal's caption names a dated day, its weekday whole, its day and its short month, "Thursday 31 Dec", the year only for another year, "Saturday 2 Jan 2027", in the Device's locale. While they are open, their toggle, "The weeks ahead" beside Due's heading, sits on `inset`, on `surface` on a phone as Attention's rows do, and keeps its words. After the last day, a `meta` line in `muted`, "That is the next 4 weeks.", ends them, followed by Hide, an act in text at `meta` size that shuts them and gives the toggle the focus.

In Attention the title leads: it keeps about 7em of the part of the row that opens it, whatever its marks. A row's mark takes at most 40% of the row, measured from the part of the row that opens it, since no row is a size container (#187), and gives way to the title before the title's two lines are cut; Overdue and Due today are never cut, nor held to the 40%. Short of room, the small signs give way first, then the mark takes a second line at the row's end, each day kept whole on its line. Where even that runs past the row, as at a large text size on a narrow phone, a mark that is never cut nor left out goes under the title, at the row's end with its chevron, and the title takes the row's width. A count and a one-word state are never cut, nor left out; a mark with a day is shown whole or not at all. A Delegated mark keeps its day, under the name when short of room, and cuts the Person's name after a whole word with an ellipsis, never to part of a word or to initials, the name held to the 40%; with no room even for its first word, the day stands alone beside the Delegated sign. A row that opens a page takes one tone step while the pointer hovers where it opens, `inset` to `ground`'s tone, and its chevron turns `ink`. On a phone, where Attention sits on the ground itself, its rows are `surface`, as `inset` always sits on `surface`, and step to `inset` when hovered.

### Links in an Entry
A Mention is the accent on its tint, a Reference is `ink` on `inset`, both at 600 with `radius-sm`. A link to a record in the Trash is `muted` on `inset` at 400, and says so in words. Under an Entry each pill ends in a remove, an x in the pill's own ink, its target grown round it as the 44px Rule asks.

### Tables and code in the words
A table is hairlines only, its header `label` in `muted`, its columns `space-4` apart with nothing after the last. Its body cells wrap between words, never inside one; its header cells and its figures (a number, an amount or a date) keep to one line, so at 320px a table of four short columns is whole, in the Journal and in the Conversation. A table still wider than its column, and a code block, which never wraps, scroll sideways in place, and the edge where either is cut is a 1px line in `edge`, drawn only while more lies beyond it.

### Conversation
The person's Message sits on the right, no wider than 85%, on `inset` with `radius-lg`. On a phone, where the Conversation sits on the ground, it is on `surface`, as Attention's rows are, and so is code in an answer, since `inset` always sits on `surface`. The Agent's words sit on the panel with no box, under a `meta` line naming who spoke. A Call going replaces the header with a bar on the accent's tint, at the column's inset: an accent dot, "On a Call in" the Context in `button` type at the accent, and a `meta` line of the time in tabular figures and what holds ("Muted", "Agent working"). From 1800px it is as tall as the header it replaces while its title is one line, so the edges under the three columns' heads stay on one line. The header's title stays in the outline for a screen reader. Between a Message sent and its answer's first words, "Agent working" sits where the answer will appear, in `meta` and `muted`, still. A Run's calls fold under its Message, the fold named by the tools it used; inside, its tools and changes are plain indented lines with no bullets, each tool in words and never in monospace, its count and how it was answered after it, set off by " · ", and a change's link is drawn as an Entry's link is, in `ink`.

On a phone, while a Call goes on, the Agent tab carries the Call's mark, and so does the side panel's Agent tab: the Lucide `phone` at 12px in the accent, on a ring, at the icon's other shoulder from the unread dot, so the two are never taken for each other. Its ring and the dot's take the tone of the tab they are on, `inset` on the current tab and `surface` on the others. In Settings the top bar carries "On a Call", a quiet button back to the Conversation holding the Call bar's dot, with no ring round it; below 1200px, short of room beside the switcher, it takes a line of its own under it, as wide as its words, at the Release button's height and above its line.

### Motion
The one motion is a page going one level deeper, beside a press fading back as it lifts (Pressed, under Buttons), which is feedback on the person's own touch. A Task's, Project's or Entry's page slides in 24px from the side, fading in over 220ms on `ease-out`. Motion takes one curve, the `ease-out` token, `cubic-bezier(0.23, 1, 0.32, 1)`: fast at once, settling softly. A page gone back to is simply there. With reduced motion it is a 160ms fade, ease-out. Composers, menus, pickers and tabs appear at once.

## Do's and Don'ts

### Do:
- **Do** take every colour from `tokens.ts` through its custom property (`var(--inset)`): the stylesheet holds no raw hex or rgb. Type, spaces and radii mostly come from their tokens too (`var(--type-meta)`, `var(--space-3)`, `var(--radius-md)`), with a few one-off px values.
- **Do** wrap anything drawn in a Context's colours in `.accent-<name>` and use `--accent` and `--accent-tint`, never a named accent.
- **Do** put an icon beside its label on the tabs, the sections of Settings, Attention's section headings (Loose's is `list`, not the circle a Task's control is drawn as), the groups of what a search finds and the primary buttons. Interface icons are Lucide, stroked with round caps, at the text colour.
- **Do** say every state in words, beside any colour it takes.
- **Do** keep text fields at 16px or larger at any width and at any font size of the browser's wherever a finger can reach them, a touch screen beside a trackpad too, so the page does not zoom when one is tapped. A field takes the larger of 16px and the browser's own size, and one drawn in a style of its own, as the Words are drafted and edited and a page's title is, the larger of 16px and that style's. Where a field's words wrap, its line is never under 1.5 times its text, or 1.25 times in a page's title, so a small font size of the browser's does not run its lines together.
- **Do** put every `:hover` look behind `(hover: hover) and (pointer: fine)`, so a tap on a touch screen leaves nothing hovered.

### Don't:
- **Don't** use the accent on anything but where the person is about to write or decide (The One Accent Rule). A secondary button is quiet, in `ink`.
- **Don't** add a shadow, blur, glow or gradient for depth (The Flat Rule).
- **Don't** draw a square control or a checkbox. Controls are pills and circles.
- **Don't** bring in a second typeface, an icon set other than Lucide, or any asset fetched from elsewhere.
- **Don't** give the app icon or the mark a Context's accent. It stands for the whole Deployment, white on an `ink` tile.
- **Don't** animate what is reached many times a day: a composer opening, a menu, a tab change.
- **Don't** use `warn` for anything but lateness, a refusal shown in words, or End Call, and `match` for anything but a search's mark. Delete is `ink`, as Drop is.
