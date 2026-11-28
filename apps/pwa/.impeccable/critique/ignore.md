# Kept on purpose

Findings a critique of the PWA drops, each with the line it rests on. Decided in #220.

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
- Text covered by Attention's layer in between, or by a Task's or a Project's page in Attention (`text-occlusion`): what lies under them is inert (SPEC 8.1).
- Search's field set off from its panel by its fill alone, about 1.1:1: its icon and placeholder show where it is (DESIGN.md, Search field).

## Elsewhere

- On Android the tabs stay above the keyboard: the person's phone is an iPhone.
- The PWA is one script of about 178 KB gzipped: the service worker keeps every file of a release, so it is fetched once per release, for one person.
