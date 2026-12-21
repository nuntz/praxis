# From 720px to 1799px the Journal stands beside one side panel

From 720px to 1799px the main screen is two panels: the Journal on the left, and one side panel on the right that shows Attention or the Conversation, one at a time, chosen by two tabs at its head, "Attention" with its count and "Agent" with its dot. It opens on Attention, as the phone does. From 1800px up the three columns stay, and the phone does not change. This amends ADR 0022's layout, its "three columns on a desktop", and leaves the rest of it standing: the main screen is three peers, none hosting the others, each composer has one send, and the phone opens on Attention. The side panel is a switch between two of the peers, as the phone's tabs are, and hosts neither. We decided this because three columns below 1800px leave the Journal's words neither a readable column nor room around them. With the panels further apart and further in, the Journal's header, Entries and composer keep to a centred column of at most 680px. Three columns first hold that column beside Attention and the Conversation at 1586px, with nothing to spare around it; at 1800px the Journal's panel is 784px, and the column has room on either side.

ADR 0022 rejected the Journal as the screen with the Agent in a dock, because a dock hides the Agent, and a Held Change with it. The side panel does neither. The Conversation it shows is a whole column, not a dock. A Held Change still waits at the top of Attention and on its Entry, counted on the Attention tab. And the Agent tab's dot says when an answer is waiting.

## Considered Options

- **Three columns at every width, with the new spacing.** Rejected: they first fit at 1586px, 20px around and between Attention at 350px, the Journal's column with its insets and the Conversation at 420px. Below that the Journal's words lose the column this is for.
- **Two panels at every width.** Rejected: at 1920px the Journal's panel would hold about 380px of nothing on either side of its column, while Attention, for which there is room, stays a tab away.
- **The side panel remembering its tab per Device.** Rejected: the phone opens on Attention, and a screen that opens on one tab or the other by what was last done is one the person has to look at before they know what it shows.
- **The side panel remembering its tab per Context.** Rejected: a switch of Context would change the Context and the side panel at once, two things moving where the person asked for one.

## Consequences

- Below 1800px Attention and the Conversation are never in view together. A Task's or a Project's page, opened from the Journal, a Run's fold or a Held Change's marker, shows Attention first, as on a phone, and a Project opened from a Run's fold hides the Conversation it was opened from. The live Attention list stands beside a Brief only from 1800px.
- What changes in the tab not shown is told on its tab: the Attention tab's count, live, and the Agent tab's dot, for an unread Brief or Review, or an answer or a failed Run's Notice that came while it was hidden. On a phone the dot keeps its meaning.
- While Attention is shown, a Call goes on, the Agent tab carrying its mark; a Message half typed waits in the Conversation's composer; and "Agent working" stands in the Conversation as before.
- The tab shown stays through a switch of Context and a reload into a Release, and nothing else is remembered.
- `r` and `/` act at once, since the Journal is always shown. `m` shows the Agent tab, then gives its composer the caret. `a` shows the Attention tab and puts the focus on it, named with its count.
- The top bar has no Attention button at any width, and Attention is no longer a layer that makes the Journal and the Conversation inert.
- From 1024px up the panels are 20px apart and from the window's edge, with a 28px inset inside each. From 720px to 1023px they keep 14px and 20px, so the Journal keeps the width of text it had: about 326px at 768px, where the new spacing would leave about 292px. Settings takes the same spacing at the same widths.
- From 1800px Attention and the Conversation are each 26% of the window, from 420px to 560px, and from 1024px to 1799px the side panel is 34% of it, between the same limits. Amended: Attention was first 420px from 1800px, as wide as the side panel, so it kept its width as it left it. It no longer does: at 1800px the side panel's 560px gives way to two columns of 468px, so the Journal's column keeps its 680px between them.
- In a window wider than 2160px the screen stops growing, at 2120px, where Attention and the Conversation reach 560px, and stands in the middle: any wider, only the ground on either side of the Journal's column would grow.
