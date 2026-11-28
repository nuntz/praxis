# On a real phone

What only a real phone shows, which no journey can: iOS Safari's own layout and its on-screen keyboard. Playwright's WebKit is not iOS Safari, and its phone emulation has no keyboard (SPEC section 13).

## The real-phone loop

`scripts/phone-loop.ts` serves a build to a real phone and says, from the phone itself, whether the screen drew and whether it froze. Reach for it when a bug shows only on an iPhone, and before merging a change to `apps/pwa/src/styles.css` or a phone layout. In #187 Attention drew nothing on an iPhone while every journey passed, and Playwright's WebKit never froze on the same build and data. This loop found the commit, then the rule, in about 20 minutes.

1. **Make the test's records** (optional, for a screen that needs to be full): write made-up Entries, Tasks and Projects into a local Deployment through its tools, and save each read the screen makes, such as `view_attention` and `list_entries`, whole as `<tool>.json` in a folder outside the repo. A test build holds only records made for the test, never a copy of production's: production holds the person's own records, and a copy outlives the test outside the Deployment that guards them. For a bug that shows only with the person's own data, ask them to bring its shape, and build records of that shape.
2. **Serve a build:** `bun scripts/phone-loop.ts --replay <folder>`, with `--commit <rev>` to build a commit in a worktree of its own, and `--patch <file>` to try one change on top of it. It listens on 127.0.0.1:8787 (`--port`), and replays each `<tool>.json` as that tool's first read in every Context. The phone needs an HTTPS address of this machine that reaches that port, such as a tailnet-only serve onto it: HTTPS, as the screen needs a secure context.
3. **Open it on the phone** in a fresh tab, closing the last one first, and leave it about ten seconds.
4. **Read the verdict** in the loop's output. Each load says when it started, how many of the counted elements it drew (Attention's rows by default; `--count <selector>`), and `FROZEN, or closed unsaid` once a page shown stops beating for two seconds. A freeze falls silent within a beat or two of the page drawing, while the person still looks at it.
5. **Read the keyboard** in the same output. Each load also says, as it changes, whether the field with the caret is `in view` above the on-screen keyboard or `COVERED`, with its box and what is shown. `--watch <selector>` tells one element instead, focused or not, such as a field the keyboard covers before it can be tapped. A line from while the page moves can say either; the one it settles on is the verdict.

To bisect, run it once per commit and read each verdict; to find the rule, one `--patch` per probe, each changing one thing.

iOS scrolls the page itself under its keyboard and then gives `visualViewport.offsetTop` from the page's top, not from where it is scrolled to, so what is shown is placed by `pageTop` less `scrollY`. In #231, `offsetTop` alone called a composer covered that the person saw in view.

Why not Playwright's WebKit: it shares no iOS-only layout code, so an iOS freeze passes there; and its `page.route` misses requests made through the service worker, so a replay there is answered by the real Deployment after the first load.

## Pages with text fields

A hand check, never run in CI, of the on-screen keyboard: whether it covers the caret or a page's Save. #159 shipped an Entry's page unchecked for it.

Run it whenever a page with text fields changes: an Entry's page (`apps/pwa/src/EntryPage.tsx`), a Task's or a Project's page (`apps/pwa/src/Inspector.tsx`), a composer (`apps/pwa/src/Composer.tsx`, the Conversation's in `apps/pwa/src/Conversation.tsx`, and `apps/pwa/src/grow-with-words.ts`), or the styles they are drawn with. Run it on an iPhone, in Safari and in Praxis added to the Home Screen and opened from there, since the two place the keyboard differently. Each case gets a pass or a fail.

| Case | Do | Passes when |
|---|---|---|
| The screen draws | Through the real-phone loop with the test's records replayed, enough to fill Attention, open Praxis, then tap Journal and Agent. | The loop counts Attention's rows within a second and never says `FROZEN`; each tab answers its tap. |
| An Entry's words | In the Journal, open an Entry's page by its Edit. Tap the end of its words and type new lines until they run past the fold, below where the keyboard begins. | The caret stays in view above the keyboard as each line is added. Save in the page's header is in reach: on screen, or brought back by scrolling up with the keyboard still open. The page does not zoom when the field is tapped. |
| Adding a Task | Through the real-phone loop with `--count .entry-page --watch ".entry-page-add input"`, and an Entry long enough that its page scrolls. Open its page by its Edit and, with the keyboard up, swipe once to the page's end: that is how a field below the words is reached. Tap the field that adds a Task and type a title. Then close the keyboard, scroll until the field is near the screen's bottom, and tap it. Last, open the page again by its Add a Task. | Once the swipe stops, the loop says `in view, keyboard up`, and the field is above the keyboard with no second swipe to uncover it. Tapped with the keyboard down, it stays in view as the keyboard comes up. Opened by its Add a Task, it is in view as the page opens. Each time, the page does not zoom and Add is in reach. |
| A Task's title | In Attention, open a Task's page. Tap its title and type until it wraps past the fold. | The caret stays in view above the keyboard, and the page does not zoom. Back is in reach. |
| A composer's words | In the Journal, tap the composer and type new lines until it stops growing, then a few more. Do the same in the Agent's tab. | It grows a line at a time and stops before it covers the column above the keyboard; the newest Entry or Message stays just above it. The caret stays in view as each line is added, and Record or Send is in reach beside the words. Once recorded or sent, it folds back. |
| A Task's dates | On the same page, tap its Due Date. | The picker opens and the page does not zoom. Once a day is picked, the page shows it. |
| The keyboard and the screen | In the Journal, tap the composer, type a line, then close the keyboard. | While it is open, the composer and its Record are above the keyboard. Once it closes, the top bar and the Journal's header are back where they were, and the tabs too, with nothing left scrolled. |
| A phone held sideways | Turn the phone on its side, tap the Journal's composer and type a few lines. | The caret and Record stay in view above the keyboard, and the page does not zoom. Turned upright again, the screen is as it was, with the words still in the composer. |
| The status bar | From the Home Screen, open Praxis in light, then in dark. | The status bar is on the screen's ground in each, its text readable, and nothing of the top bar is under it. |
| The bounce | Drag down and up on the top bar, then on the tabs, then in a column. | The screen does not move under the top bar or the tabs; a column bounces at its ends on its own. |

Record each run below, replacing the last one: the date, the commit deployed, the iOS version, and each case's result. File a failure as a ticket.

## The last run

2026-11-28, iOS 27, in Safari and from the Home Screen: the fix of #231, its page built as `index-BhFh1xhR.js`, with made-up records only (two Entries, one of 30 lines, and 20 Tasks due that day).

| Case | Result |
|---|---|
| The screen draws | Pass, through the real-phone loop, counting Attention's rows: each load drew all of them, 28 to 30, within a second, and none went `FROZEN` while shown. |
| An Entry's words | Pass. |
| Adding a Task | Pass in Safari and from the Home Screen, watched as the whole row, `.entry-page-add`. Opened by its Edit, one swipe to the page's end brought the row above the keyboard (its box 282–338 of 0–384 shown in Safari, 287–343 of 0–416 from the Home Screen). Tapped with the keyboard down, it stayed in view as the keyboard came up. Opened by its Add a Task three times in each, it was in view each time; where the page fitted itself before iOS scrolled, the row's bottom 11px, its padding, stayed under the keyboard (339–395 of 0–384, 371–427 of 0–416) with the field above it, which the person saw in view. |
| A Task's title, A composer's words, A Task's dates | Pass, on the build before the page measured again as the keyboard settled. |
| The keyboard and the screen, A phone held sideways, The status bar, The bounce | Pass, on that same build. |
