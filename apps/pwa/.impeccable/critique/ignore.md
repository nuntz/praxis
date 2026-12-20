# Kept on purpose

Findings a critique of the PWA drops, each with the line it rests on. Decided in #220, for the Journal and its composer in its second review and its third (#471), for the Conversation and the Call in theirs (#263) and their third (#498), for Search in its second review (#292), for the main screen's shell in its third (#440), for Attention in its third pass (#448), for the current Context's half of Settings in its review (#560), and for the Deployment's half in its own (#581). Type is as decided in the review of the three columns' type, which filed #309, #310 and #311.

## Attention in between, and the keys

- `a` pressed while Attention is open in between focuses its heading, not closing it: SPEC 8.11 says it "Opens Attention".
- The third skip link reads "Open Attention" in between, whether Attention is open or not: SPEC 8.11 gives its wording.
- No key opens the Context switcher or Settings: SPEC 8.11's table of keys is the whole set.
- The letter keys cannot be turned off or remapped (WCAG 2.1.4): SPEC 8.11 sets that criterion aside.
- The open layer covers the Journal's words without dimming them: DESIGN.md, the Flat Rule.
- Below 1200px, Tab reaches the Release button, and "On a Call" in Settings, before the gear or Done on the line above: SPEC 8.1 puts the button "just before Settings" in the bar from 1200px up and on a line of its own under it below, one order of the page serving both.

## Layout

- The Conversation is wider than the Journal in a window between 1200px and about 1245px: DESIGN.md fixes the desktop Conversation at 420px, and SPEC 8.1's "never wider" is for the in-between layout.
- With the composer focused, a phone held sideways shows little of the Journal: the layout at each width is fixed (SPEC 8.11); #228 checks it on an iPhone.
- The Journal does not visibly lead Attention and the Conversation: they are three peers (ADR 0022).
- The phone opens on Attention, a tab with no composer: SPEC 8.1, ADR 0022.

## Words

- The phone's third tab says "Agent" and opens a column titled "Conversation": SPEC 8.1 names the tab.
- An empty Journal, Conversation or Attention says one line, with no pointer onward: SPEC 8.1 gives the words.

## Drawn as DESIGN.md prescribes

- The composer drawn as a box inside its panel (`nested-cards` on `form.composer`): DESIGN.md, Composer.
- A Notice in the Conversation in its bordered box inside the panel (`nested-cards` on `p.notice`): DESIGN.md, A Notice in the Conversation.
- The app icon's tile with a 9px corner (`design-system-radius` on `.mark`): DESIGN.md, the app icon's tile.
- Text covered by Attention's layer in between, by a Task's or a Project's page in Attention, or by an Entry's page in the Journal (`text-occlusion`): what lies under them is inert (SPEC 8.1; an Entry's page opens "over the whole Journal column … as a Task's page opens over Attention", SPEC 8.4).
- Text covered by the open Context list (`text-occlusion` under `div.context-list`): SPEC 8.1, "Its list is a menu", which stands over the screen as DESIGN.md, Elevation & Depth, has "a menu, a picker, the context list" do.
- A focused skip link covers the wordmark and the switcher (`text-occlusion` under `.skip-links a`): SPEC 8.11, "shown at the top left on `surface` … over the whole top bar".
- Search's field set off from its panel by its fill alone, about 1.1:1: its icon and placeholder show where it is (DESIGN.md, Search field).

## The Journal and its composer

- `#` alone opens no picker: SPEC 3.2, "The `#` picker opens only when a character follows the `#`."
- The `@` picker closes past 60 typed characters, so a longer name is found by its start: SPEC 3.2, "A picker looks no further than 60 characters into what is typed".
- A picker offers "New Person “…”" or "New Project “…”" after one letter, and beside a record of exactly that name: SPEC 3.2, "Either picker offers to make a new Person or Project from what was typed."
- An Inline Task's line shows in the words and its Task again as a row under them: SPEC 8.4, "An Inline Task's line shows as typed, with no checkbox. Its Task is shown with the Entry."
- An Entry's page shows a code fence in the words' face, not monospace: SPEC 8.4, "Never rendered: both composers and an Entry's page".
- An Entry's words, a Task's title and a Person's name have no length limit, so an Entry can be tens of thousands of characters long: SPEC 3.2, "Words: plain text, kept exactly as typed"; #190 adds no limit.
- A tap on a link to a record in the Trash does nothing: it says so in words (DESIGN.md, Links in an Entry), and no link in an Entry's words is a control.
- A link in an Entry's words, and the Entry its "Follows up" line names, are shorter than 44px on a touch screen: DESIGN.md, the 44px Rule, "A link within a line of text keeps the line's height".
- On a phone, a tall Entry's "…" button stays in its head, out of view once the Entry is scrolled into: DESIGN.md, Entry, "on a phone the time lines up with the 44px button at the line's end".
- Jump to latest covers part of a line above the composer while it shows (`text-occlusion` on `button.jump-to-latest`): DESIGN.md, Buttons, "centred above the composer".
- An Entry in Arabic is laid out left to right: SPEC 8.11, "Chinese, Japanese and scripts written right to left are not supported".
- Focusing the composer at the newest moves the Entries up by its second line: SPEC 8.2, "Focused, it opens to its two lines at once"; DESIGN.md, the Newest Beside the Composer Rule.
- On a desktop a long "Edited by" mark wraps short of the toolbar's width: DESIGN.md, Entry, "the top line keeps the toolbar's width clear at its end at all times".
- With no network, a picker says "No Person to choose." in a Context with Persons: SPEC 8.4, "with no network, where none can be made, it says only that there is none".
- A Mention's or a Reference's name shows again in its pill under the words: SPEC 8.4, Entries "each with its Tasks, its links".
- `flat-type-hierarchy`: DESIGN.md, Typography, the Hierarchy's fixed sizes.
- The hint about `[]`, `@` and `#` shows only on the empty Journal: SPEC 8.1, "Under the Journal's, a step smaller, it says what the first Entry's words can hold".
- A long name in a Mention's or a Reference's pill can end on one word alone: SPEC 3.2, words are kept exactly as typed; DESIGN.md gives `text-wrap: pretty` only to search's notes and lines and an Entry's page's hints, never to the person's names.
- The field that adds a Task on an Entry's page shows "return" on a phone's key: SPEC 8.4, "Enter adds it and leaves the field ready for the next".
- "Show earlier Entries" costs more as the Journal grows, about 200ms a press at 1,000 Entries with the CPU slowed fourfold: #190 held "1,000 Entries load 50 at a time and scroll at 60 fps", for one person.

## The Conversation and the Call

- A Call goes on for up to 15 seconds after a Message in it is refused at the cap: SPEC 6, Counting, "The Device sends a sign of life every 15 seconds (`note_call_alive`), and with each the Call's cost so far is reported to the Deployment object, which answers whether the cap is reached."
- Two tabs that start a Call at once are both on a Call until the next sign of life: SPEC 6, "The Device of the first learns of it from its next sign of life."
- "Agent working" sits under an "Agent" line, so the word is said twice: DESIGN.md, Conversation, "under a `meta` line naming who spoke", and "'Agent working' sits where the answer will appear".
- A failed Run's Notice takes the bubble's radius and right edge, so it can read as a faded Message: DESIGN.md, A Notice in the Conversation, "a `rule`-bordered box with `radius-lg` … outside its bubble and aligned to its right edge".
- With no network a phone says so three times, in the top bar, in the Conversation's foot and under the Call button: SPEC 8.8 and 8.5 each give their line, the Call button "shown but cannot be pressed, and says why".
- At a full column's top, with a mouse, "Show earlier Messages" and "Show earlier Entries" can be pressed over 36px of their 40px target: DESIGN.md, the 44px Rule, "grown round its line, so nothing moves".
- From another tab on a phone, a Call shows only as the Agent tab's 12px mark, with no time and no "Muted": SPEC 8.5, "the Call's mark … named in words: 'Agent, on a Call'".
- The Call bar's tint is about 1:1 against a phone's ground in light: DESIGN.md, Conversation, "a bar on the accent's tint"; its words say it is a Call.
- Only the newest Message's failed Run can be tried again: SPEC 4, `retry_run`, "Only the newest Message's: one sent since has moved the Conversation on."
- A failed Run's Notice for a refused key gives no next step under the Message: SPEC 5.6, the key refused "is a standing Notice in Attention until a call succeeds".
- The Notice of a Call's end gives no time: SPEC 6, "That Notice is about the last Call, so it goes once the next Message is sent or the next Call starts".
- A press from the keyboard fades back over 160ms as a tap does: DESIGN.md, Buttons, Pressed, "back over 160ms on `ease-out` once it lifts".
- Below 320 CSS px, as a phone at 200% zoom is, the Call button is cut at the header's edge and the open switcher scrolls sideways: SPEC 8.11, "WCAG 2.2 AA", whose reflow is held at 320 CSS px.
- A 1280px window at 200% zoom leaves about 135px for the Messages: SPEC 8.2, a screen scrolls as a page only "under 370px tall".
- As an answer's first words take the place of "Agent working", the "Agent" line over it rises a few pixels: DESIGN.md, Conversation, "'Agent working' sits where the answer will appear, in `meta` and `muted`, still".
- Focusing the Conversation's composer at the newest moves the Messages up by its second line: SPEC 8.2, "Focused, it opens to its two lines at once"; DESIGN.md, the Newest Beside the Composer Rule.
- The Conversation's open composer folds a moment after a press elsewhere, and the foot moves then: SPEC 8.2, "after a press, only once no further press of a double-click could follow".
- The Call bar's line of what holds takes a second line once it holds the time, "Muted" and "Agent working" with its count: DESIGN.md, the One Line Rule, "Anything else wraps where it would run past".
- A person's Message keeps its leading and trailing spaces and its blank lines: SPEC 8.5, "The person's own Messages show as typed."
- An answer of characters that draw nothing shows as an empty answer: SPEC 8.5, a Message from the Agent "is rendered as an Entry's words are"; SPEC 3.2, words "kept exactly as typed".
- With a mouse, a Run's fold focused draws its ring round its 40px target, over the line above it: DESIGN.md, the 44px Rule, "its target is 40px with a mouse, grown round its line, so nothing moves"; Buttons, Focus, "a 2px `ink` outline, 2px off, on everything".
- A second tab of the same browser shows no Call going in the first, and a Call started there ends it: SPEC 6, "A Call is carried by the tab that started it".

## Search

- Wider than a phone, a press outside the search does not end it while it asks something: SPEC 8.4, "a press or the focus going anywhere outside the search, with nothing asked, or Escape, folds it back to its field."
- A Project or a Person found sets its chip and clears the words, and does not open: SPEC 8.4, "A Project found … sets the Project chip to it and clears the words, so it leads to everything in it".
- "Open" leads every open Project found: SPEC 8.4, "A Project found says it is Open, Finished or Dropped".
- A Person found shows when it was made: SPEC 8.4, "A hit's time reads as the Journal's days do".
- A hit's time reads "Fri, Nov 27 · 1:50 AM" beside marks that give a day as "25 Nov": SPEC 8.4 gives the hit's time, "Wed, Nov 18 · 7:55 PM"; DESIGN.md, Task row, "A mark gives a day as "3 Dec"".
- On a phone the back arrow, the field and the chips sit at the top of the search's screen, out of a thumb's reach: SPEC 8.4, "a back arrow beside the field, the chips in one row that scrolls sideways, … what is found, and the tab bar".
- Nothing found offers to lift each chip set, one at a time, and never all at once: SPEC 8.4, "for each chip set says what it keeps out and offers to lift it".
- The time picker shows seven controls, Any time, three days back and a range of two fields with its button: SPEC 8.4, "The time chip offers Any time, Today, Last 7 days, Last 30 days and a range of days, its two ends named fields".
- A Task found is two Tab stops, its round control and its title: SPEC 8.4, "A Task found keeps its round control, which finishes it, … and its title opens it in the Journal."
- "Found N" counts the Entries folded under Close in meaning: SPEC 9.4, "One `search` tool returns one ranked list."
- While a newer search is out, the count shown keeps its number for the words before until "Searching…" after 300ms: DESIGN.md, Search field, "what is shown for the one before is dimmed and busy … and after 300ms with no answer the status says "Searching…"".
- Close in meaning's line does not name the words its Entries are close to: SPEC 8.4, "with a line saying these hold none of the words but are about something close".
- Offline on a desktop the field's × and the chips cannot be used, so Escape is the way out: SPEC 8.4, "Offline, the field is shown but cannot be used".
- Text covered by an open chip's picker (`text-occlusion` under `div.chip-picker`): DESIGN.md, Chips, "Its picker is a `surface` box … It opens inside its column".
- With many pages shown, each change reads every page shown again, ten `search` calls with five hundred found: SPEC 8.4, what is found "follows each change as the Journal does", and "what it brings joins its kind's group, so no group is cut short".
- On a phone, a set chip can lie past the row's edge once the row is back at its start: SPEC 8.4, the chips "back at its start once a chip is set or lifted" (#292).
- A Task found's line gives its time before Overdue, Waiting or Delegated: SPEC 8.4, "Its line says where it stands with Attention's marks after its time and Author".
- Offline with a search asking, "Search needs the network." is said both under the chips and as the red line: SPEC 8.4, "Offline, the field is shown but cannot be used, and says "Search needs the network."", and a read that fails is "said there in its place until a read is shown".
- A count on two lines moves the list by a line as "Searching…" takes its place and gives it back, and a failed newer search, recovered, moves it in three steps: SPEC 8.4, "With no answer 300ms after a search is asked, the status says "Searching…""; DESIGN.md, Search field, "A newer search that failed leaves it dimmed and busy, the status empty, with the red problem line saying why".
- The line saying search answered from words alone moves the list as it comes or goes, and may come with no input, once meaning can be asked again: SPEC 8.4, "the line saying why stays under the count".
- The empty field's note goes with the first letter typed and comes back with the last one deleted: SPEC 8.4, "The field empty and focused says it searches the Entries, Tasks, Projects and Persons of the Context".
- An unset chip's `rule` edge is about 1.4:1 on its ground: DESIGN.md, Chips, "`surface` with a `rule` border"; Rule, "When the Device asks for more contrast, it takes `muted`'s value, so every edge stands out at 3:1 or more".

## Type

- An Entry's words are 17px beside a Message's 15px from 720px up and 16px below, the Agent's answer as the person's, and a Task's title under its Entry 2px under the words: DESIGN.md, the Words Lead Rule, "An Entry's words are always the largest running text on the screen (17px)", and Body, "a Message's words".
- Inline code is 0.88em of its words, so 14.96px in an Entry and 13.2px in the Agent's answer from 720px up, 14.08px below, while a code block is 14px in both, under a Message's words: DESIGN.md, the Words Lead Rule, "inline code at 0.88em, a code block in `code block`".
- Below 720px the base is 16px while Row title, Button, Label, Meta and Caption keep their sizes: DESIGN.md, Body on a phone, "the base size below 720px".
- A Task's title is 15px on a phone, under the phone's 16px base, in Attention as under its Entry: DESIGN.md, Row title, "a Task's at every width, in Attention, under its Entry and on its Entry's page, with no phone step".
- A Notice's words, in the Conversation and in a standing Notice, are set in the base, 15px from 720px up and 16px below, not in Meta: DESIGN.md, Body, "a Notice's words, in the Conversation and in a standing Notice in Attention", and "Below 720px each is Body on a phone".

## Attention

- A Task's page opened from a Project's names the Project in its Back, its Project line and the inert row under it (`repeated-container-text`): SPEC 8.3, Back goes "from a Task's page opened from a Project's page, to that Task's row there", and the page shows "its Project, with taking it out of one".
- Below 320 CSS px, as a phone at 200% zoom is, a row's title keeps its 7em and runs past the row: SPEC 8.11, "WCAG 2.2 AA", whose reflow is held at 320 CSS px, and DESIGN.md, Task row, the title "keeps about 7em of the part of the row that opens it".
- The weeks ahead's marks end further right than Attention's rows' marks: DESIGN.md, Task row, the weeks ahead draws its Tasks "with no calendar button, no chevron and no hover step".
- With four standing Notices at once, as the worst-case records hold, they take a phone's first screen and the sections start below it: SPEC 8.3 puts the standing Notices before the sections, and each says what it is and what to do.
- With 1,000 Tasks in Attention, a width change on a phone is one long task of about 470ms and load about 500ms: #187 asked for a few layouts, not a few for each row, and #242 left paging out of scope; Attention holds every row, for one person.

## Settings

- A tap on the time zone field opens no list until something is typed: DESIGN.md, Time zone field, "Typed in, a picker opens under it in the flow".
- On a phone, "‹ Settings" scrolls away with a long section: DESIGN.md, Settings, "a section opens with a header of its own, as a Task's page does".
- "in Devices", in Brief and Review's Notifications, is a smaller target than a button: DESIGN.md, the 44px Rule, "A link within a line of text keeps the line's height".
- Spend says nothing more near the cap or at it: SPEC 8.6, "A standing Notice shows in Attention only, and leads to the section that deals with it".
- What went wrong with one row of a list is said under the whole list, which may be out of view: SPEC 8.6, "said once, under the group it came from".
- A current Context marked to retire does not say which Context comes next: SPEC 8.6 gives the row's words, "Retires when you leave Contexts. Its 2 Connections end.".
- A Context whose name holds a curly apostrophe or two spaces together is deleted only by typing exactly those: SPEC 10.4, "`delete_context` takes the name as typed, and refuses one that is not the Context's". It can be renamed first.
- The first-Context screen does not say what a Context is: SPEC 8.6, "a Deployment with no Context shows only the form that makes one".

## Elsewhere

- On Android the tabs stay above the keyboard: the person's phone is an iPhone.
- In forced colours the switcher, the gear and the Attention button lose their pill, and the current tab, the open Attention button and the chosen Context differ by weight alone: DESIGN.md takes every colour from `tokens.ts`, and the person does not use forced colours.
- The PWA is one script of about 178 KB gzipped: the service worker keeps every file of a release, so it is fetched once per release, for one person.
