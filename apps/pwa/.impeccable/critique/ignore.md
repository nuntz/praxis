# Kept on purpose

Findings a critique of the PWA drops, each with the line it rests on. Decided in #220, for the Journal and its composer in its second review, and for the Conversation and the Call in theirs (#263).

## Attention in between, and the keys

- `a` pressed while Attention is open in between focuses its heading, not closing it: SPEC 8.11 says it "Opens Attention".
- The third skip link reads "Open Attention" in between, whether Attention is open or not: SPEC 8.11 gives its wording.
- No key opens the Context switcher or Settings: SPEC 8.11's table of keys is the whole set.
- The letter keys cannot be turned off or remapped (WCAG 2.1.4): SPEC 8.11 sets that criterion aside.
- The open layer covers the Journal's words without dimming them: DESIGN.md, the Flat Rule.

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

## The Conversation and the Call

- A Call goes on for up to 15 seconds after a Message in it is refused at the cap: SPEC 6, Counting, "The Device sends a sign of life every 15 seconds (`note_call_alive`), and with each the Call's cost so far is reported to the Deployment object, which answers whether the cap is reached."
- Two tabs that start a Call at once are both on a Call until the next sign of life: SPEC 6, "The Device of the first learns of it from its next sign of life."
- "Agent working" sits under an "Agent" line, so the word is said twice: DESIGN.md, Conversation, "under a `meta` line naming who spoke", and "'Agent working' sits where the answer will appear".
- A failed Run's Notice takes the bubble's radius and right edge, so it can read as a faded Message: DESIGN.md, A Notice in the Conversation, "a `rule`-bordered box with `radius-lg` … outside its bubble and aligned to its right edge".
- With no network a phone says so three times, in the top bar, in the Conversation's foot and under the Call button: SPEC 8.8 and 8.5 each give their line, the Call button "shown but cannot be pressed, and says why".
- From another tab on a phone, a Call shows only as the Agent tab's 12px mark, with no time and no "Muted": SPEC 8.5, "the Call's mark … named in words: 'Agent, on a Call'".
- The Call bar's tint is about 1:1 against a phone's ground in light: DESIGN.md, Conversation, "a bar on the accent's tint"; its words say it is a Call.
- Only the newest Message's failed Run can be tried again: SPEC 4, `retry_run`, "Only the newest Message's: one sent since has moved the Conversation on."
- A failed Run's Notice for a refused key gives no next step under the Message: SPEC 5.6, the key refused "is a standing Notice in Attention until a call succeeds".
- The Notice of a Call's end gives no time: SPEC 6, "That Notice is about the last Call, so it goes once the next Message is sent or the next Call starts".
- A press from the keyboard fades back over 160ms as a tap does: DESIGN.md, Buttons, Pressed, "back over 160ms on `ease-out` once it lifts".
- Below 320 CSS px, as a phone at 200% zoom is, the Call button is cut at the header's edge and the open switcher scrolls sideways: SPEC 8.11, "WCAG 2.2 AA", whose reflow is held at 320 CSS px.
- A 1280px window at 200% zoom leaves about 135px for the Messages: SPEC 8.2, a screen scrolls as a page only "under 370px tall".

## Elsewhere

- On Android the tabs stay above the keyboard: the person's phone is an iPhone.
- The PWA is one script of about 178 KB gzipped: the service worker keeps every file of a release, so it is fetched once per release, for one person.
