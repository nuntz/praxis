# Praxis: specification

Praxis is a self-hosted, journal-centric personal task manager for one person. It is agentic-first: an Agent and the person work on the same Journal, outside agents reach it over MCP, and every capability is a tool before it is a screen. It runs on the person's own Cloudflare account.

This document says what Praxis does. It is meant to be sliced into implementation issues.

## 1. How to read this

- **Terms** are defined in [`GLOSSARY.md`](GLOSSARY.md) and capitalised here, except the person and the states open, closed and actionable. The glossary wins on what a word means.
- **Reasons** are in [`docs/adr/`](docs/adr/). Each section names the ADRs behind it. An ADR wins on why, and on any option it rejects.
- **This spec** wins on what is built. Where it only restates an ADR it says so by naming it.
- Tool names are working names. They may change until the first release, after which a name is a contract with outside agents.

**The person** means the one human a Deployment belongs to. A **Person** (capitalised) is someone the person deals with, kept as a record in one Context.

## 2. Principles

These hold everywhere. When a slice seems to need an exception, the slice is wrong.

1. **The Journal is the only truth** (ADR 0001). Anything worth keeping is an Entry or derives from one. The Conversation is a way of working on the Journal and can be lost without losing anything true.
2. **Nothing crosses a Context** (ADR 0003). Not a link, a view, a search, a Person, a Notification or the Agent's knowledge.
3. **One tool seam** (ADR 0007). The screen, the Agent and a Connection all go through one registry. Nothing is made for one caller.
4. **Every change reports its Effects** (ADR 0007). A caller never has to read again to learn what a change did.
5. **The Agent acts at once, and only the person's words are held** (ADR 0005). Safety comes from being able to put things back, not from asking first.
6. **State is derived, never set** (ADR 0002, 0011, 0012). A Task's state follows from what has happened to it. Rules are applied by the system, on the server, and work with no model.
7. **No words leave** (ADR 0010). Text from a Journal or a Conversation goes only to the providers the person gave a key for, and to files the person makes by hand. Never to logs, traces, Notifications or Run records.
8. **A Deployment is one person.** No tenants, no sharing, no roles.

## 3. The domain

### 3.1 Context

ADR 0003, 0006.

- The person defines Contexts. There is always at least one.
- Every Entry, Task, Project and Person belongs to exactly one Context. Someone dealt with in two Contexts is two Persons.
- A Context has a name, an accent colour (section 8.11), a time zone, a Brief time, a Review day and time, a Notification switch, and one Conversation.
- **The time zone** is set when the Context is made, defaulting to the zone of the Device it is made on, and is changed only by the person's hand, to any zone of the IANA database. Both when it is made and in its settings it is chosen from the browser's list of those zones, narrowed as the person types and each shown with its offset now, and a zone the browser lists by a former name found by its current one too, its row showing both, as "Europe/Kiev (Kyiv)", so a name such as "Paris" or "CET" is never typed in its place. Travel changes nothing by itself: when a Device's zone differs from the Context's, that Context's settings show both, with one tap to switch. There is no Notice and no prompt. A change moves no date, because a Due Date and a Defer Date are days. Only "today" and the hour of the Brief and the Review shift.
- The person always has one current Context in the PWA. It decides what they see, which Conversation they are in and where new records go. There is no combined view.
- **Retiring** a Context hides it and ends its Connections. Nothing is deleted. The person can bring it back, which does not restore the Connections.
- **Deleting** a Context is offered only for a retired one (section 10.4).
- **Moving a record** to another Context is the one act that crosses the boundary (section 3.9).

### 3.2 Entry

ADR 0001, 0008, 0025. Glossary: Entry, Author, Version, Follow-up, Standing Entry, Reference, Mention, Inline Task.

An Entry has:

- **Words**: plain text, kept exactly as typed. No ids, no markup that means anything to the server. The server never reads words to find Tasks or links. The screen shows them as Markdown (section 8.4).
- **A time**: when it was made. Set by the server on arrival, or by the made-at time on a write from the person's hand (section 4.6). It is an instant, shown in the Context's time zone, so the Journal's days agree with "today".
- **An Author**: the person, the Agent, or a Connection shown by its name. Stamped by the tool layer, never stated by the caller. An Entry the person edits becomes theirs.
- **Whether it came through the Conversation.** It does not link back to a Message, and an Entry recorded in a Call carries no mark that it was spoken.
- **Links**, kept beside the words: References to Tasks and Projects, and Mentions of Persons, each optionally anchored to a span of the words. An anchor whose span is gone stays on the Entry without one.
- **At most one Follow-up link** to one earlier Entry it continues or corrects. This is the only direct link between two Entries.
- **A Standing mark**, or none (section 5.5).
- **Versions**: every earlier state of its words.

Rules:

- The person writes an Entry directly in the Journal's composer with no Run.
- An Entry recorded by the Agent from the Conversation holds the person's words verbatim, trimmed of filler and never paraphrased, with no Markdown added, and has the person as Author. The tool layer tells it by the words alone: every word of the Entry is one the person said in the Message the Run answers, in the order they said it, case, accents and punctuation aside, though some they said may be left out. A word added or moved makes it the Agent's. The Agent composes prose only when asked, and such an Entry has the Agent as Author. What was said together becomes one Entry; the Agent splits only on a plain change of subject.
- Adding or removing a link never changes the words, makes no Version and is never a Held Change.
- **Inline Task**: a marker the person types in an editor. The editor, using a parser in the domain package, turns it into the list of Tasks passed to `record_entry`, or to `edit_entry` for a marked line an edit adds. The Task it makes is the same as any other, and editing the words later cannot delete it. The same holds for what the person types to link something.

**What the person types.**

- **An Inline Task** is a line that starts with `[]`. `[ ]` and `- [ ]` are accepted too. A leading `- ` alone is a list item and makes no Task. The rest of the line is the Task's title. The marker stays in the words. The syntax carries no date and no Project: those are set on the Task.
- **A Mention**: `@` opens a picker of the Context's Persons. **A Reference**: `#` opens a picker of its Tasks and Projects. A picker offers first the records whose name starts with what was typed, then those with a word that starts with it, then the rest that hold it, each newest first. Picking puts the name into the words, with the `@` or `#` kept, and anchors the link to it. A space typed straight after a pick takes the place of the one the pick added. Either picker offers to make a new Person or Project from what was typed. The `#` picker opens only when a character follows the `#`. A picker looks no further than 60 characters into what is typed: past that it is words, and a longer name is found by its start. A `#` and a space at the start of a line is a heading, and a picked Reference never has that space. While a draft holds a pick, its composer names what it will link on a line under the words; an edit that drops a pick's link takes its name off that line.
- Only a pick makes a link. `@ali` typed and left is text. The parser never matches a name to a record, since two records can share one.

**Versions.** Every saved change to an Entry's words keeps the words before it as a Version, with who changed them and when, for as long as the Entry exists. No pruning and no coalescing. A Version covers the words only. An Entry whose words have changed shows an edited mark, naming the last Author to change them when that was not the person. Opening it lists the Versions newest first, five at first and five more at each "Show earlier Versions". Each is headed by whose change replaced its words, and when, dated as the Entry's page is, "28 Nov, 4:00 PM", the year only for another year: "Before your change", "Before the Agent's change", "Before <Connection>'s change". Each is compared from the current words to its own, toward what restoring it does, so what goes is in the current words and what comes is in the Version (section 8.4). The one whose words are the current words says "These are the words now" in place of Restore. Restoring one is a new change with Effects, and the words it replaced become a Version. Restored words that contain an Inline Task marker make no Task. A restore is said under the Entry, "Words restored to those before your change at 01:58", and the focus goes there. With no network the Versions say they need it in their own box, and are read again once the live channel is back.

### 3.3 Task

ADR 0002, 0011. Glossary: Task, Origin Entry, Waiting, Delegated, Finished, Dropped, Due Date, Overdue, Deferred, Recurrence.

A Task has:

- **A title**, and nothing else of its own. It has no body: what there is to say about a Task is said in Entries that Reference it.
- **An Origin Entry**, always, whoever created it. A Task is made only with an Entry named (section 4.8).
- **An Author**, as for an Entry: a Task the person renames becomes theirs.
- **A Project**, or none.
- **A Due Date** and **a Defer Date**, both optional, both days with no time of day.
- **A Recurrence**, or none.
- **The Person it is Delegated to**, or none.
- **What it waits on**: any number of Tasks and Projects in its own Context.
- **Its events**: what has happened to it. State is derived from these.

A Task has no parts. Work that turns out to have parts becomes a Project in one call (`make_project_from_task`), and the Task keeps its Origin Entry.

### 3.4 Task state

A Task is **open** or at one of two ends:

- **Finished**: it was done.
- **Dropped**: the person decided not to do it. The record stays where it was. Dropping is not deleting.

Either end can be reopened, and a Task at one end reaches the other only by being reopened first: finishing a Dropped Task or dropping a Finished one is refused. Reopening does not bring back waits that had ended or a Recurrence that has moved on to a newer Occurrence.

An open Task can be any of the following at once:

| State | Holds when |
|---|---|
| **Waiting** | it waits on a Task or Project that is still open |
| **Delegated** | a Person is doing it |
| **Deferred** | its Defer Date has not come yet |
| **Overdue** | its Due Date has passed |

- A Task is **actionable** when it is open and none of Waiting, Delegated or Deferred.
- Every Task in every tool result carries its derived state and the reason for it: which end it reached and when, what it waits on, who it is Delegated to, the day it is Deferred until, the day it became Overdue. No caller works out state.
- "Today", and so Overdue and Deferred, is the current day in the Context's time zone.

- There is no leading state. On the screen each state that holds is its own mark, Overdue is marked on the date, and nothing is ranked. The only order is in Attention, where a Task sits in the first section it fits (section 8.3). A row of Attention, one line or two when its title is long, shows one mark and the rest as signs; that is for room, and its page shows every mark.

This replaces the single ordered state decided earlier in [Sub-tasks and dependencies](https://github.com/nuntz/praxis/issues/6).

**Waiting.**

- One relation, no types, no lag. A cycle is refused when the wait is made, listing each Task whose wait would close it. Only a Task waits, so a cycle runs through Tasks alone.
- A wait is only between Tasks and Projects in one Context, never on a Person. It can cross Projects.
- A Task never waits on the Project it is in: closing a Project drops its open Tasks, so that wait could only end with the Task dropped. Such a wait is refused, and so is moving a Task into a Project it waits on.
- A wait ends when the thing waited on is Finished or Dropped, a Task dropped with its Project among them. The released Task is an Effect of that change, by rule. When it was a drop, the Agent says so. Waiting on something closed is refused.
- Waiting locks nothing: a Waiting Task can be finished, and what it waited on is left untouched.
- Only an open Task waits: its waits end when it reaches an end, and a closed Task is refused a wait until it is reopened, as for a delegation.

**Delegated.**

- To one Person, by an explicit act (`delegate_task`), never inferred from a Mention. Delegating to another Person hands it on, and the delegation runs from then.
- Only an open Task is Delegated: delegating a closed one is refused until it is reopened, as an end is.
- The Person has no access to the Deployment. There is no accept or decline.
- It ends when the person finishes the Task, drops it or takes it back.
- "Waiting for Alice to reply" is a Task Delegated to Alice that other Tasks can wait on.

### 3.5 Recurrence

ADR 0011.

- A Recurrence is a rule on a Task, not a record. Each Occurrence is a Task of its own, only one is ever open, and all share one Origin Entry.
- The next Occurrence is made when the current one is Finished or Dropped, as an Effect of that change. The clock never makes one.
- The rule is one of two kinds:
  - **A schedule**: every N days; every N weeks on chosen weekdays; every N months on a day of the month or its last day; every N years. No nth weekday, end date, count or second rule.
  - **An interval** counted from the closing day: N days, weeks, months or years.
- What the rule sets is the next Occurrence's Due Date. For a schedule: the first date on it after both the current Due Date and the closing day. A day the month lacks falls on that month's last day. For an interval: the closing day plus the interval. The closing day is the day the Task reached its end, in the Context's time zone.
- A schedule counts from the Due Date the Task had when the rule was set, and the Task reads it with the rule: every N days from that day, every N weeks from its week (weeks run Monday to Sunday), every N months from its month, every N years on its day and month. Setting the rule a Task already has changes nothing and keeps that day.
- A Task with a Recurrence must have a Due Date: `set_recurrence` on a Task with none is refused, and so is clearing the Due Date of one that has a Recurrence. Only an open Task takes a Recurrence: a closed one is refused until it is reopened.
- The next Occurrence carries the title, the Author, the Project, the rule, the delegation, the Origin Entry and the gap in days between its Defer Date and its Due Date. The delegation runs from the closing. Waits and References stay with the Occurrence they were made on, and the Occurrence closed becomes a plain Task. Made by rule, it is an Effect of the change that closed the one before.
- Changing the rule applies from the next Occurrence. Moving the open Occurrence's Due Date changes that Occurrence only, since the schedule still counts from its own day.
- Dropping an Occurrence still makes the next one. Ending a Recurrence is removing the rule from the open Occurrence.
- Reopening an earlier Occurrence gives a plain Task.
- Future Occurrences do not exist until each is made. A view of the weeks ahead works them out from the rule, and a Task's page the next one's days (section 8.3).

### 3.6 Project

ADR 0002, 0012.

- A Project has a name, an optional Due Date that says nothing about its Tasks', and the Tasks in it. It has no description: what there is to say about it is said in Entries that Reference it. It is the only thing that contains Tasks.
- Two Projects may share a name.
- A Project is open, Finished or Dropped. It can be Overdue. It is Finished only when declared, by the person, or by the Agent or a Connection through the tool, and never because its Tasks ran out.
- A Project with no open Task is flagged in Attention as needing a next Task or finishing.
- Finishing or dropping a Project drops the Tasks still open in it and ends their Recurrences, each as an Effect. Closing a Project is never refused: unlike a Task, a Project at one end is declared at the other directly, without being reopened first.
- A Project can be reopened. The Tasks dropped with it stay Dropped.
- A Task can join a closed Project, or be reopened in one; the Project stays at its end, and declaring an end again drops its open Tasks.
- A Task's place in a Project is the Task's own. A Task joining, changing or leaving a Project (`move_task`) changes the Task alone, whatever state it is in, and the Project reads its Tasks.
- `make_project_from_task` makes a Project named after the Task, unless given a name, with no Due Date, and the Task becomes its first Task with its title and Origin Entry. A Task already in a Project leaves it for the new one, since a Project holds no Project.

### 3.7 Person

- A Person has a name and belongs to one Context. Nothing else is kept about them: what there is to say is said in Entries that Mention them.
- A Person can be Mentioned in Entries and have Tasks Delegated to them.
- Two Persons may share a name, and the server never guesses that they are the same. A picker tells them apart by the latest Entry that Mentions each.

### 3.8 Deleting and the Trash

ADRs 0014 and 0027. Glossary: Trash.

A delete sends to the Trash the record and only what cannot exist without it. It is never refused for what hangs off the record.

| Deleted | Goes with it | Stays, changed (each an Effect) |
|---|---|---|
| **Entry** | The Tasks it is the Origin Entry of, open or closed, with every Occurrence and the Recurrence of a recurring one. Its own References and Mentions. | A Follow-up of it stays and shows that it continues a deleted Entry (not an Effect). |
| **Task** | Its Recurrence, if it is the open Occurrence. No next Occurrence is made. | Tasks Waiting on it stop Waiting. Earlier Occurrences stay. Its Origin Entry is never touched. |
| **Project** | Nothing. | Its Tasks stay and show no Project. Tasks Waiting on it stop Waiting. |
| **Person** | Nothing. | Each open Task Delegated to them is taken back. |

- Every other link to a deleted record is kept but **dormant**: shown as deleted, back on restore, removed only with the record. A dormant link is not an Effect. No Entry's words change at any point.
- What was deleted together is one item in the Trash with one clock, and comes back together. Restoring a Task whose Origin Entry is in the Trash restores that Entry and everything that went with it.
- On restore a dormant link comes back unless its other end has changed since: a Task moved to another Project stays there; a Task goes back to Delegated only if still open and Delegated to nobody else; a wait resumes only if the waiting Task is still open, and never to close a cycle made while it was away. References, Mentions and Follow-up links always come back. Each link that comes back to a Task is an Effect.
- A dormant link whose Task is in the Trash too waits there with it, and comes back by the same rules when the Task does.
- A record that comes back is an Effect `made`, the one asked for by the call and the rest by rule. A Task that comes back holds no link to a record in the Trash now: the link is taken as that record's delete would have taken it, and kept dormant with it. A wait on something that reached an end meanwhile is released.
- `restore` and `remove_for_good` take the id of any record in the item.
- A trashed record is left out of every view, list and search. It cannot be changed or linked to. The only calls on it are restore and, by the person's hand, removal for good.
- **Removal for good** happens 30 days after the delete, or when the person removes an item or empties the Trash. On the screen either waits until the person leaves the Trash (ADR 0027): the tap marks what would go and sends nothing, the item says it will be removed for good when the person leaves, and Keep it, or Keep them for the whole Trash, takes the mark off, as Escape does with the focus on either. The removals are sent when the Trash section closes, by another section of Settings, closing Settings, switching Context or the Release button's reload (section 8.8), never when the app is hidden or killed. The mark is the screen's alone: until they are sent the item is in the Trash for every caller, and the Agent may restore it. A removal that cannot be sent removes nothing, and the screen says so; one whose item has left the Trash meanwhile is skipped, and nothing is said. `empty_trash` takes `up_to`, the `deleted_at` of the newest item the screen showed, read a page at a time or not, and removes every item deleted at or before it: an item deleted after it stays, so emptying never removes what the person was not shown. Removal at 30 days waits for nothing. It takes the record, everything deleted with it, all its Versions and every dormant link to it, and leaves no marker. A Follow-up of it becomes an ordinary Entry, and a Task once Delegated to a Person removed keeps no trace of it. A Task deleted on its own goes with its Origin Entry's removal, since no Task is left without one. Its summaries in the change log are blanked. It leaves both search indexes.
- A removal's Effects are each record removed, `deleted` with an empty summary, and each record not in the Trash that lost a link to one, `changed` by rule. Removal at 30 days is the Context's alarm, not a call, so it goes in no change log; a reader learns of it by reading.
- A record removed for good is gone from everything Praxis holds within 30 days of its removal, not at once, because a Backup lives 30 days (section 10). What the Agent quoted of it stays in the Conversation until the person clears that Conversation (section 5.8): the Conversation is the record of what the Agent heard, said and called, dropped whole and never edited. The screens for emptying the Trash and deleting a Context say that Praxis cannot reach a file the person downloaded, and the Trash's says that the Conversation keeps what the Agent quoted until it is cleared.

### 3.9 Moving a record between Contexts

ADR 0003, 0006.

- Only the person's hand moves a record. It is a Deployment tool.
- A move takes a whole unit, and the person is shown all of it before confirming:
  - **An Entry's unit**: the Entry, its Follow-ups and theirs in turn, and the Tasks that came from them, with every Occurrence of a recurring one.
  - **A Project's unit**: the Project, its Tasks, their Origin Entries, those Entries' Follow-ups and theirs in turn, and any other Tasks those Entries made. It goes no further. A Task is never left without its Origin Entry.
- `get_move_unit`, a read offered to the hand only, shows the unit in the Context it would leave. `move_record` takes the ids shown, and is refused when what would move is no longer that.
- **Dropped at the boundary**, with the text kept, each an Effect:
  - every Mention in a moved Entry;
  - a Reference between something moved and something that stays, in either direction;
  - a wait between something moved and something that stays, in either direction, so a Task left behind stops Waiting;
  - a delegation, which is taken back, and the moved Task's earlier delegations with it, since the Person stays;
  - a moved Task's place in a Project that stays;
  - the Follow-up link of a moved Entry to an Entry that stays;
  - a Standing mark.
- **What goes with the unit**: every Version, each Recurrence, each record's Author, and each Task's and Project's events. A Task taken back or whose wait stopped at the boundary arrives so, at the time of the move.
- In the Context left, each record of the unit is an Effect, deleted with no summary, the one asked for by the call and the rest by rule; each record that stays and lost a link is changed by rule; and a Held Change on an Entry that goes lapses. Its change log's summaries of the unit's records are blanked, so none of their words stays there. In the Context moved to, each record of the unit is made. Each goes in that Context's change log under `move_record`, with the person's hand as caller and the time it arrived there, and `move_record` returns both; when the destination did not answer, only the source's, and says the unit has not arrived.
- Nothing is made in the destination. No Person or Project there is matched by name.
- A record in the Trash cannot be moved, and is in no unit: a Follow-up in the Trash stays where it is. While a Task in the Trash has its Origin Entry in the unit, the move is refused, since a Task never leaves its Origin Entry: restoring it or removing it for good mends that. A dormant link to a moved record is dropped.
- Both Contexts' change logs record the move.
- Ids are unique across the Deployment, and a record keeps its id when it moves.
- The unit is never lost and never visible in both Contexts. The source hides it and marks it as moving; the destination takes it under a move id so a retry cannot add it twice; the source removes it only once the destination has confirmed. An interrupted move is finished from the source's alarm, through the Deployment object. For a moment the unit is in neither Context's view.
- A unit whose destination was deleted before it arrived comes back to the source, each record made by rule. A Context holding a unit on its way out cannot be deleted until it arrives.
- A move into a Context whose object is stuck on an upgrade is refused, before anything leaves the source.

## 4. The tool seam

ADR 0005, 0007, 0008, 0015.

### 4.1 Three groups of tools

- **Context tools** run inside one Context's object and take no Context as input. The Context is fixed before the call arrives: by the screen's current Context, by the Conversation, or by the Connection's address.
- **Deployment tools** run on the Deployment object and are offered to the person's hand only.
- **Conversation tools** run inside one Context's object and are offered to the person's hand only (section 4.12). They are how the screen reaches the Conversation.

The screen reads and writes only through tools. What the server pushes to it, the Effects of each change and the Agent's answer as it is written, comes over one live channel that carries nothing upward (section 9.5).

### 4.2 Callers

Five callers, used by the offering table and by tests:

| Caller | Who |
|---|---|
| **Hand** | The person, in the PWA. |
| **Agent** | The Agent in a Run the person started, by a typed or spoken Message. |
| **Clock** | The Agent in a Run the clock started: a Brief or a Review. Reads only. |
| **Connection** | An outside agent through a Connection. Held to the Agent's rule. |
| **Read-only Connection** | A Connection limited to reading. Reads only. |

Which caller is offered which tool, and which calls are held, is metadata of the tool, enforced in the tool layer and never in a prompt.

### 4.3 Results

A result is a success or an error from a closed set of codes:

| Code | Meaning |
|---|---|
| `not_found` | No such record in this Context, or it is in the Trash. For a call to a Context, no such Context to reach: one never made, or one retired. |
| `invalid_input` | The input is malformed. |
| `not_offered` | This caller is never offered this tool. |
| `held` | The call would change the person's words. For a Connection this is the refusal, and it says to add a Follow-up or ask the person to make the edit. For the Agent it is not an error: the result is the Held Change it left. |
| `stale` | A change to an Entry's words was made against a Version that is no longer current, or a link against an anchor's text that the words no longer hold at its span. |
| `refused` | A rule stands in the way. The result lists each thing in the way as data. |

- A change is refused only for what it brings, not for faults already there.
- A call that asks for what is already so succeeds with no Effects.
- Dates in input are dates, never prose. The caller resolves "next Friday" using the Context's time zone.

### 4.4 Effects and the change log

- Every write returns the record it changed and its Effects: every record made, changed or deleted, the record itself among them, what happened to each, and whether the call did it or a rule did. A call that changes nothing says so and has no Effects.
- An Effect carries the record's id and a one-line summary, the same summary reads use.
- A Context is not a record, but a change to its settings, such as its time zone, is an Effect on the Context, carrying its id and its name as the summary. A time zone change changes no Task: its dates are days, and what today makes of them is derived when read.
- A Deployment tool that changes a Context returns its Effect on the Context to its caller. Only a rename goes in that Context's change log, since it is the one such change a reader of the Context sees: the accent shows only on the person's screen, a retired Context cannot be read, and a new Context's log starts empty. The Deployment object keeps no change log.
- A Connection is not a record either. A Deployment tool that makes or changes one returns an Effect on it, carrying its id and its name as the summary. Retiring a Context ends its Connections, and deleting one deletes them, each an Effect by rule. None of these goes in a change log.
- Nor is a Held Change (section 4.7). Leaving one is an Effect on it, made, and making, cancelling or lapsing one an Effect on it, deleted, carrying its id and its summary. These go in the change log, so the screen hears them, but `list_changes` gives a Connection none of them, and no change whose Effects were all on Held Changes. The person's tap still shows to it as the change it made to the Entry, under `make_held_change`.
- Nor is a Device. A Device tool returns an Effect on it, carrying its id and its name as the summary: made when something is first switched on there, changed when it is renamed or switched, and deleted when it leaves the list. None goes in a change log. When it was last seen changes with no Effect.
- Neither is the spend cap. `set_spend_cap` returns an Effect on it, carrying its fixed id and its new amount as the summary, and it goes in no change log.
- The same Effects go into a **change log** in the Context's object, each with its caller and the time the call arrived.
- `list_changes` since a cursor serves the PWA catching up, a Connection polling, and the Agent, which is given a bounded digest of what changed since the last Message it answered.
- `list_changes` can be narrowed to one caller, a Connection by its id whatever its name or whether it reads only now, and can list from the newest change back, its cursor giving the earlier ones, which is how Changes in settings reads it (section 8.6). Narrowed or not, a page with nothing after it gives the cursor where the log stands.
- The change log is kept 90 days, pruned by the Context's alarm. A caller whose cursor is older is told to read afresh: `list_changes` gives no changes, says so, and gives the cursor where the log now stands, to ask from once it has.
- A connected PWA receives the Effects of each change and patches what it shows.

### 4.5 One call, one transaction

- Each call is one transaction in one object. There is no batch tool. A compound change exists only as a named tool: `record_entry` and `make_project_from_task`.
- Every write accepts an optional key from the caller, remembered for 30 days per caller. A repeat returns the first result and does nothing again. A key given again with another tool is `invalid_input`. The Agent's calls get a key from the runtime.

### 4.6 Made-at

`record_entry` and `finish_task` accept the time they were made. It is offered to the hand only and refused if in the future. It sets the Entry's time and the Task's closing day. The call is otherwise judged against the Journal as it is on arrival, and the change log records when it arrived.

### 4.7 Held Changes

ADR 0005. Glossary: Held Change.

- One thing is held: a call from the Agent that changes or deletes the words of an Entry whose Author is the person. That covers `edit_entry`, `delete_entry` and `restore_entry_version`.
- The held call changes nothing but the Held Change it leaves, and returns it, marked `held`. It is first checked as the change would be: words it already has change nothing, a change against a Version no longer current is `stale`, and one that would take the Standing Entries past their ceiling is refused, so no Held Change is left already lapsed or bound to be refused.
- The Held Change says who asked and when, "Asked by the Agent, 01:58", since only the Agent leaves one. An edit or a restore shows, under "What your tap changes", the Entry's words now compared with those the tap brings, as a Version is (sections 3.2 and 8.4), and the Inline Tasks it would make. A delete shows the Entry's words, says the Entry goes to the Trash, where it can be restored, and lists the Tasks that would go with it, so the tap covers them. Its one-line summary says what the tap does, in none of the Entry's words.
- Made, cancelled or lapsed, it is replaced wherever it is shown, in Attention and the Conversation, by a line saying so, "Made by your tap", "Cancelled" or "Lapsed: its Entry changed", and the focus goes to the line where the person tapped, or where it was as one lapsed. A tap on one that lapsed before the screen heard says "That change no longer applies: its Entry changed" there. The lines go when the person next acts, and are never stored.
- Only the person's tap makes it (`make_held_change`). A typed or spoken "yes" never does, and the Agent says so. Made, the change is the Agent's: its Version and the edited mark name the Agent, and the Entry stays the person's.
- It can be cancelled by a tap or by telling the Agent.
- It lapses the moment the Entry changes underneath it, so a tap never makes a change other than the one shown: when its words change, by any caller or another Held Change made, when it goes to the Trash, and for a delete when the Tasks that would go with it change, as when one is added or a Recurrence makes its next Occurrence on the Entry. A link, a Standing mark, or a change to one of its Tasks that makes no other leaves it waiting. A lapse is an Effect by rule of the change that caused it.
- Leaving, making, cancelling and lapsing are each an Effect on the Held Change (section 4.4).
- With each Message it answers, the Agent is told which Held Changes are still waiting.
- An Entry the Agent composed becomes the person's once they edit it, and its words are held from then on.
- There is no undo of a Run and no cap on how many changes a Run makes. Things are put back by ordinary means: the Trash, Versions, reopening.

### 4.8 Entries, Tasks and links in the tools

- `record_entry` takes the words, a list of Tasks to make with it, a list of links, and optionally the Entry it is a Follow-up to.
- `edit_entry` takes the new words, the Version they were made against, and a list of Tasks to make with them: the Inline Tasks the edit added. `restore_entry_version` makes none.
- A change to an Entry's words moves each anchor to where the text it spans now is, so a change on both sides of a span keeps it. A change that inserts into or deletes from an anchor's span leaves the link on the Entry without its anchor.
- `add_task` attaches a Task to an Entry that exists. There is no bare `create_task`.
- A link in `record_entry` or `add_link` may name a new Person or Project to make in the same call.
- A link that names a record now in the Trash is recorded dormant. An Entry's words are never refused for a link.
- Two links alike, to one record at one span or both with none, are read as one link. `remove_link` removes an Entry's links to a record: every one with no anchor given, the one at that span given an anchor, and the one with no anchor given `anchor: null`. `add_link` given an anchor with its `text` links only while the words hold that text at its span, and is refused as stale otherwise, so a link put back never lands on words changed meanwhile. `add_link` given `anchor: null` adds a link with no anchor beside one at a span, and given no anchor adds nothing where the Entry links the record already.
- Only a change to an Entry's words states the Version it was made against.

### 4.9 Reads

- Two named views (`view_attention` and `view_ahead`), one filtered list per kind, get by id, one search, `list_changes`, `list_connection_calls`, `list_trash`, `list_held_changes`, and `get_move_unit`, what moving a record would take.
- Lists are paged by cursor, 50 by default.
- An Entry comes with its words in full, its links and its Tasks. A Task comes with its derived state and the reason.

### 4.10 Context tools and who is offered them

This is the offering table of ADR 0015. The copy kept in the repo for tests must equal it.

Every **read** is offered to all five callers, except where noted:

| Area | Reads |
|---|---|
| Entries | `get_entry`, `list_entries`, `list_entry_versions` |
| Tasks | `get_task`, `list_tasks` |
| Projects | `get_project`, `list_projects` |
| Persons | `get_person`, `list_persons` |
| Views | `view_attention`, `view_ahead`, `search`, `list_changes` |
| Trash | `list_trash` |
| Held Changes | `list_held_changes` (hand, Agent and Clock; never a Connection) |
| Notices | `list_notices` (hand only: the standing Notices of section 8.3) |
| Settings | `get_settings` (the Context's name, its time zone, today's date there, the Brief and Review times, the Notification switch) |
| Runs | `list_runs`, `get_run` (hand only: a Run record, never its words) |
| Connection calls | `list_connection_calls` (hand only) |
| Moving | `get_move_unit` (hand only: what moving a record would take, section 3.9) |

`get_settings` is offered to every caller because a Connection needs the time zone and today's date to resolve "next Friday".

`view_ahead` returns the open Tasks and Projects with a Due Date, and the open Tasks with a Defer Date, in the coming days: from tomorrow, 28 by default, 90 at most. Today is not ahead: what is due today or Overdue is in Attention's Due section, and a Defer Date of today has come. Each is listed on the day it falls on, by day, and a Task with both its days ahead is listed on each. A Recurrence's future Occurrences are worked out from its rule, each as if the one before it were closed on its Due Date, or today once that has passed, and marked as not yet existing: they have no id, and name the open Occurrence they would follow.

`list_entries` can be narrowed to Standing Entries, which is how the person sees the full list in one place and how a Connection reads them.

**Writes.** Clock and Read-only Connection are offered none. "Held" means section 4.7 applies when the Entry's Author is the person, and the call otherwise runs at once.

| Tool | What happens | Hand | Agent | Connection |
|---|---|---|---|---|
| `record_entry` | An Entry is recorded, with its Tasks and links | yes | yes | yes |
| `edit_entry` | An Entry's words change | yes | held | held (refused) |
| `restore_entry_version` | An Entry's words go back to a Version | yes | held | held (refused) |
| `delete_entry` | An Entry goes to the Trash | yes | held | held (refused) |
| `add_link`, `remove_link` | A Reference or Mention is added or removed | yes | yes | yes |
| `add_task` | A Task is made on an existing Entry | yes | yes | yes |
| `mark_standing`, `unmark_standing` | An Entry becomes or stops being a Standing Entry | yes | yes, only when asked | no |
| `finish_task`, `drop_task`, `reopen_task` | A Task reaches an end or leaves it | yes | yes | yes |
| `rename_task` | A Task's title changes | yes | yes | yes |
| `set_task_dates` | A Task's Due Date or Defer Date is set or cleared | yes | yes | yes |
| `set_recurrence`, `remove_recurrence` | A Task gains, changes or loses its Recurrence | yes | yes | yes |
| `delegate_task`, `take_back_task` | A Task is Delegated to a Person or taken back | yes | yes | yes |
| `wait_on`, `stop_waiting` | A Task starts or stops waiting on a Task or Project | yes | yes | yes |
| `move_task` | A Task joins, changes or leaves a Project | yes | yes | yes |
| `make_project_from_task` | A Task becomes a Project | yes | yes | yes |
| `delete_task` | A Task goes to the Trash | yes | yes | yes |
| `create_project`, `rename_project` | A Project is made or renamed | yes | yes | yes |
| `set_project_due_date` | A Project's Due Date is set or cleared | yes | yes | yes |
| `finish_project`, `drop_project`, `reopen_project` | A Project reaches an end or leaves it | yes | yes | yes |
| `delete_project` | A Project goes to the Trash | yes | yes | yes |
| `create_person`, `rename_person`, `delete_person` | A Person is made, renamed or sent to the Trash | yes | yes | yes |
| `restore` | An item comes back from the Trash | yes | yes | no |
| `remove_for_good` | One item in the Trash is removed for good | yes | no | no |
| `empty_trash` | Everything in the Trash deleted up to `up_to` is removed for good | yes | no | no |
| `make_held_change` | A Held Change is made by the person's tap | yes | no | no |
| `cancel_held_change` | A Held Change is cancelled | yes | yes | no |
| `set_brief_time`, `set_review_time` | A Context's Brief or Review time is set or switched off | yes | yes | no |
| `set_notifications` | A Context's Notification switch is turned | yes | no | no |
| `set_time_zone` | A Context's time zone is changed | yes | no | no |
| `clear_conversation` | A Context's Conversation text is dropped, refused when a Message came after `up_to` | yes | no | no |
| `rebuild_search_index` | The Context's meaning index is rebuilt from the Journal | yes | no | no |

The set may grow and inputs may gain optional fields freely. There are no version numbers on tools or on the endpoint. The schemas live in the domain package.

### 4.11 Deployment tools

Offered to the hand only, never to the Agent or a Connection.

| Area | Tools |
|---|---|
| Contexts | `list_contexts`, `create_context`, `rename_context`, `set_context_accent`, `retire_context`, `bring_back_context`, `delete_context` |
| Moving | `move_record` |
| Connections | `list_connections`, `create_connection`, `rename_connection`, `set_connection_reading_only`, `end_connection` |
| Devices | `list_devices`, `rename_device`, `set_device_notifications`, `set_device_offline_copy`, `remove_device` |
| Spend | `get_spend`, `set_spend_cap` |
| Export | `make_export`, `restore_export` (setup only), `get_last_backup` |
| Runs | `save_run_transcript` |

Never offered to the Agent or a Connection in any form: removing anything for good, defining, renaming or retiring a Context, moving a record between Contexts, anything that mints or shows a credential, and a Device's own settings.

`create_context` takes the name, the time zone and the accent colour. The time zone is then kept in the Context's own object, which is why changing it is a Context tool. `retire_context` refuses the last Context not retired, since there is always one.

The repo keeps a copy of who is offered each Deployment tool, by hand, beside the table of section 4.10, and the generic test of section 13 calls each as every caller.

### 4.12 Conversation tools

ADR 0001, 0010. Offered to the hand only, never to the Agent, the Clock or a Connection.

| Tool | What happens |
|---|---|
| `send_message` | A Message from the person is added to the Context's Conversation and starts a Run. It says whether it was typed or spoken. |
| `list_messages` | The Conversation's Messages, paged back to the start, with the Notices under them and each Run's folded calls. |
| `retry_run` | A Run that failed is tried again from the person's Message, as a new Run. Only the newest Message's: one sent since has moved the Conversation on. A Brief or a Review is never tried again this way. |
| `note_shown` | The screen says it has shown a Brief or a Review in a focused window, which makes it read (section 5.4). The person never calls it by a tap. |
| `start_call`, `end_call` | A Call is set up in this Context, or ended (section 6). |
| `note_call_alive` | The Device in a Call sends a sign of life every 15 seconds, and learns from the Call's record whether the object has ended it (section 6). The person never calls it by a tap. |

- They return no Effects and write nothing to the change log, because the Conversation is not data. What a Run changes is reported by the Context tools it calls, as always.
- They are in the offering table and its tests like any other tool. The oracle of section 13 holds them to changing no domain table.
- `clear_conversation` stays a Context tool, since it is listed with a Context's settings.
- The answer is not the result of `send_message`. It arrives on the live channel (section 9.5) and is read back with `list_messages`.

## 5. The Agent

ADR 0001, 0004, 0005, 0010, 0016, 0017, 0024.

### 5.1 One Agent, one Conversation per Context

- There is one Agent. Each Context has exactly one continuing Conversation with it, compacted once it passes about 80,000 tokens, keeping about the last 20,000 as they were. Briefs and Reviews come hours apart, after the model's prompt cache has expired, so a Run sends its whole Conversation at the price of writing it to the cache: the size it is compacted at bounds what a cold Run costs. There is no list of past Conversations.
- Inside a Context the Agent knows the other Contexts' names and nothing else. It cannot read, search, count or record in them. Asked about another Context, it says to switch, which the person does by hand.
- The Agent's tools are Praxis's Context tools and nothing else: no outside MCP server, no web search, no fetching a URL, no running code. A link in an Entry stays a link, and the Agent says it cannot open it.
- The Agent runs on Pi Durable inside the Context's object. The runtime's tables hold only the Conversation.

### 5.2 Runs

Glossary: Run.

- A Message from the person starts a Run. So does the clock, for a Brief or a Review. Nothing else does: not a saved Entry, not a Connection's write, not a date passing.
- Runs in a Context happen one after another.
- At the start of every Run the Context's object asks the Deployment object for the other Contexts' names and whether a Run may start (section 9.2). This is the same for a Run the person started and one the clock started, and the Worker hands the Agent nothing.
- At the start of every Run the Agent is given: the Context's Standing Entries with their dates, today's date, the Context's name, and the other Contexts' names. With each Message it answers it is also given the Held Changes still waiting and a bounded digest of what changed since the last Message it answered. Nothing else from the Journal: everything else it fetches through tools, so what it knew shows in the Run's tool calls.
- A Run is limited to 25 model rounds when the person started it and 10 when the clock did. The numbers are in code. A Run that reaches the limit stops, says so in its last Message, and its record marks it as cut short.

### 5.3 Acting when asked

- The Agent makes a change at once, with no tap and no draft: recording Entries; creating, finishing, rescheduling, delegating and deleting Tasks; making Projects and Persons.
- The one exception is the Held Change (section 4.7).
- The Agent judges what is worth recording as an Entry, without needing a cue, and always says what it recorded. This is the same for a typed Message and a spoken one.
- When it composes, in an Entry or a Message, the Agent may use the Markdown of section 8.4, and is told the set. An image it puts in an Entry waits for a tap.
- There is no "save this Message". What the Agent says enters the Journal only as an Entry with the Agent as Author, when asked.
- A correction the Agent must keep honouring is recorded as a Standing Entry, when asked.

### 5.4 Acting unprompted: the Brief and the Review

ADR 0004. Glossary: Brief, Review.

- **Brief**: once a day, at a time the person sets for the Context. A new Context starts with it on, at 07:00. It says what is due, what became actionable, and what is Delegated or Waiting and has gone quiet.
- **Review**: once a week, on a day and time the person sets for the Context. A new Context starts with it on, on Sunday at 17:00. It lists stale Tasks, Projects with no next Task, and Entries that look like they hold a Task nobody made.
- What has gone quiet is the Agent's judgment from the Journal. There is no threshold setting. It is said only in a Brief or a Review: Attention lists Delegated Tasks by age and judges nothing (section 8.3).
- Either can be switched off for a Context. There is no Brief across Contexts.
- A Clock Run is offered reads only. It cannot change anything or leave a Held Change. If it thinks something should change, it says so.
- It leaves one Message in the Context's Conversation and never an Entry.
- A new Brief replaces an unread one, and the same for a Review. One that has been read stays as an ordinary Message. A Brief with nothing to raise still takes away an unread one, since what that one said is no longer so; one that failed, or waits at the cap, takes nothing away, since it read nothing.
- A Brief with nothing to raise leaves no Message. A Review with nothing to raise says so in one line.
- A Brief or Review is **read** once Praxis has shown it in a focused window on any Device. Read is held once per Context. There is no "mark as read".
- A run that could not happen on time happens as soon as it can and is dropped once the next one is due.
- The Review is one Message. What the person does about it is ordinary Conversation.
- A Brief or Review sees the Journal only. It neither mentions a calendar nor apologises for lacking one.
- Without the Agent's key no Brief or Review is ever due.
- A Brief or Review is a Run like any other, after any going, and told what every Run is told at its start. It answers no Message, so it is not told the Held Changes waiting or what changed. A Message sent while one is going waits behind it and keeps its own limit of 25 rounds.
- A Brief or Review with nothing to raise answers so in a fixed word. Praxis leaves no Message for a Brief, and its own one line for a Review. Each ends by naming the ids of the Tasks it raises, which Praxis takes off before showing it, and counts how many have been Finished since it was taken.
- A Brief or Review the model could not be reached for is tried again after five minutes, then a gap doubling each time up to an hour, in code. One whose key or request the provider refused, or that the model declined, is not tried again, since no wait mends any of these: it is dropped, and the next is tried when it comes. Either way Attention's line stands until one of its kind runs. One due at the cap looks again every 15 minutes. Setting or switching on a time, or changing the time zone, starts none at once for a time already gone by that day: the next comes at its time.

Changes that need no judgment are the system's and not the Agent's: a Recurrence making its next Occurrence, a wait ending, a Project's Tasks being dropped, the Trash expiring. They work when the model is unavailable.

### 5.5 Memory and Standing Entries

ADR 0016. Glossary: Standing Entry.

- The Agent's only lasting memory is the Journal. There is no memory store.
- Nothing searches the Conversation: not the search tool, not the Agent, not a Connection. The person can scroll back through every Message.
- Praxis supplies the compaction summary. It carries only what is in flight: what the person was last working on, questions left unanswered and any Held Change still waiting. It names records and does not restate them.
- A **Standing Entry** is an ordinary Entry with a mark. Versions, the Trash and the Export apply unchanged.
  - The person marks or unmarks any Entry by hand. The Agent records and marks one when asked, in the person's words, and never unasked.
  - A Connection can read Standing Entries but cannot mark or unmark one, and its outside agent is not handed them.
  - A Context's Standing Entries have a ceiling on their total size, not their number: 10,000 characters as seen, in code. A mark that would pass it is refused with the reason, the other Standing Entries listed as in the way. So is a change that lengthens a Standing Entry's words, since it would pass it as surely. One in the Trash keeps its mark and its room, so restoring it is never refused and nothing is dropped from it, and removing it for good frees the room. It is not given to the Agent while there.
  - The mark is kept beside the words, like a link: marking or unmarking changes no words, makes no Version and is never held. It is a change to the Entry, with an Effect.
  - When two disagree the newer wins: the Agent is given them oldest first, each with the day it was made, and read as they stand when the person's Message is sent. A Follow-up to one is not standing unless marked.
  - It stays in its Context. One that should apply in two is written twice.

### 5.6 The model

ADR 0017.

- One model from one provider, reached directly from the Worker with the person's own API key. No gateway, no fallback.
- The key and the model's name are in the Deployment's configuration outside the repo (section 12). No tool or screen reads or sets the key, and it is never in an object.
- The model must be one the code ships a price for. One with no shipped price fails the deploy with the reason. The first release ships a price for one model, Claude Sonnet 5.5, which also writes the compaction summary. Another model is a release.
- **The key is optional.** Without one there is no Agent: the Conversation says so in place of its composer. The Journal, the screen, Connections and search work as normal, and nothing is shown as broken.
- **When the model cannot be reached**, a Run the person started retries for seconds, then ends as failed. The person's Message stays, with a Notice under it that is not a Message and a way to try again. Nothing is answered later by itself. A Message sent while that Run was going is answered in its turn, as after an answer, and keeps a Notice of its own if it fails too. Trying again is a new Run, with its own record, that answers the Conversation as it stands: what the failed Run already changed stays changed, and the new Run sees it.
- **Four failures are told apart**, by the provider's answer.
  - **The model declined**: the provider answered, and the model itself declined to answer (its stop reason `refusal`). It is told by that stop reason, read first, and never by the model's explanation, which can quote the person: it is not logged, nor read for the key's words. No wait and no key mends it. A reworded Message may be answered, and a Brief's or Review's only a release mends. It shows only on the Run that failed, saying the model declined, and is not retried. It is no standing Notice, and neither raises nor ends the key's.
  - **The key refused**: wrong, out of credit, or at the provider's own limit. The provider's status (401, 402, 403), its error's type, or its own sentences for low credit or its spend limit tell it, read first, since it answers those as a 400. Never a word alone of its message, which can quote the request. It is a standing Notice in Attention until a call succeeds. It is not retried, and since the key is the Deployment's, its Notice shows in every Context and a call succeeding in any ends it.
  - **The request refused**: the provider answered the request itself with a 4xx that is not the key, a rate limit (429) or a timeout (408), such as an invalid request (400), a model it does not know (404) or a request too large (413). No wait and no key mends it, only a release or a changed Conversation. It shows only on the Run that failed, saying the provider refused Praxis's request, and is not retried. It is no standing Notice: it is not the Deployment's, and it ends with no call succeeding.
  - **The model unavailable**: anything else, such as a rate limit, the provider overloaded or erring (5xx), or no answer. Only waiting mends it, and it shows only on the Run that failed.
- A Run that failed is logged with why, and with the provider's HTTP status and its error's type where its answer has them, such as `400` and `invalid_request_error`. Never the answer's message, which can quote the request, nor anything of a declining model's explanation (ADR 0010).
- A Brief or Review that was due retries with a growing gap during an outage. Attention shows one line with the reason, and no Notification is sent.

### 5.7 Spend

ADR 0010, 0017.

- One cap, in money, per calendar month, for the whole Deployment. Set by the person's hand. There is always one: a Deployment starts with 20 US dollars, which setup says. The month is UTC's, since the Contexts may each keep another time zone.
- Counted from Run records, Call records and embedding, against a price table shipped with the code. Each Context's object reports what it spent to the Deployment object, which keeps the month's running total and answers whether a Run or a Call may start. A report is the Context's whole total for the month, so one repeated or overtaken counts once; one that corrects it, as a Call's end reported once the network is back after the object ended it for want of a sign of life (section 6), takes its place, so the month counts the Call only for its own time. A correction the Deployment object does not take, its call failing, is kept by the Context's object with each month it changes, and sent again with its next report or by its alarm until it is taken, or handed over as the Context is deleted; each is the Context's whole total for the month as it is sent, so one sent twice counts once. A Run counts in the month it started. The provider's own spend limit is the hard backstop, and setup says to set one.
- A warning shows at 80%.
- At the cap: no new Run starts, whether the person or the clock would start it, and `send_message` is refused with the cap in the way and its Message kept nowhere; a Run already going finishes, and so does one for a Message accepted before the cap was reached, waiting behind it; no Call starts, and one going ends, the voice saying so first (section 6); embedding of newly saved Entries stops, and search answers from words and says so. The Conversation's composer is replaced by a Notice that links to the cap in settings, and a Message or a Call refused at the cap is said by that Notice alone, in no problem line of its own, while Attention's standing Notice of the cap shows from the same moment. The Journal's composer, the screen and Connections keep working.
- A Brief or Review due at the cap waits for the cap to be raised or the month to turn, and is dropped once the next one is due.
- Raising the cap takes effect at once.
- The spend of a deleted Context stays as monthly totals with no name attached, so the month's count never goes down.

### 5.8 What is kept of what the Agent did

ADR 0010. There is no agent log.

- **The runtime's record**: what the Agent heard, said and called is the runtime's record of the Conversation, in the Context's object. It is kept until the person clears that Conversation, which drops all of it at once and leaves the Journal, the change log and the Run records as they were. It keeps what the Agent quoted of a record since removed for good, and is never edited to take that out (section 3.8).
- **The change log**: what changed, with the caller.
- **A Run record**, which holds no words: what started the Run, when, the model, tokens, cost, how it ended and which changes it made, each by kind and id. Kept for good. A Run that failed, or was not started because of the cap, still leaves one. `list_runs` and `get_run` give it to the person's hand; a change older than the change log's 90 days is only counted.
- **A Run Transcript** is a file the person saves of one Run, by hand, from the Run's calls folded under its Message, or from the Notice under a Message whose Run failed: the prompt and the tools it was offered, the Message it answered as the model was shown it, each answer of the model with its calls, and each call's result. It is the only way Conversation text leaves for debugging. It is not an Export. A Run still going, one never started and one whose Conversation was cleared since have none.
- **Clearing** waits until the person leaves Conversation and search (section 8.6), and is refused while a Run is going. `clear_conversation` takes a required `up_to`, an ISO 8601 instant: the time of the newest Message the screen had read as Conversation and search opened, since Settings stands in the Conversation's place and what comes while it is open is not shown, a person's Message when it was sent, a Brief or a Review when it was taken, so the Device's clock plays no part. It is refused, and nothing is dropped, when the Conversation shows a Message that came after it, so clearing never drops what the person was not shown; the person looks at it and clears again. Otherwise it drops all of it at once. It changes no record and leaves no Effect, like the Conversation tools. Each Run record lets go of its handles on the Conversation and of where the Agent was last told the change log stood, so the first Message after is told the newest changes; nothing it says of its Run changes. It also starts afresh a Conversation the runtime cannot open (section 11), which shows no Message, so the screen has read none: it is dropped whole whatever `up_to` says. So is a Conversation kept while the Deployment has no model to open it with, which shows none either: it can be cleared without the model's key.
- Platform logs carry ids, tool names, result codes, counts and timings, and what a Run, a Call or an embedding spent, on every setting. There is no verbose switch.
- So the month's spend can be split by what drove it and counted outside the screen, a Run, a Call and an embedding each leave a line in the platform's logs, of codes and figures alone and no ids: a Run's as its record ends, or is written already ended at the cap, with how it ended, what started it, the model, its tokens, its cost and why if it failed, read back from the record so it holds what was spent while going; a Call's as its row ends, however it ended, with how, its seconds and its cost, and one more when a late end corrects it, the Device reporting its own end of a Call the object ended for want of a sign of life, with how it now ended and the difference in its seconds and its cost, which a reader adds to its first line, so the two equal its record (with no id, a line can't name the one it would replace); an embedding's as it is counted toward the month, with how many texts and what they cost. Summed over a Call's lines, the seconds and the cost are its record's, and counting the first lines counts each Call once. A correction goes into the logs as the late report arrives: when that falls in a later month than the object's end, the logs lower the later month, while the records correct the month each end falls in.

## 6. Voice: the Call

ADR 0021. Glossary: Call.

- A Call is a live spoken exchange the person starts and ends by hand, inside one Context's Conversation. It is the only voice in Praxis. Dictating an Entry is left to the Device's keyboard.
- **The voice model is a front.** It has no tools and is given nothing from the Journal. It hands what the person asks to the Agent, so each request is an ordinary Run. It starts every Call blank and is never given earlier Messages. Its instructions ship with the code, one file for the one voice model (`apps/worker/src/voice/gpt-live-1.2.ts`): hand over every request but a greeting or small talk, claim to know or to have done nothing, speak what it is given in its own words, and stop speaking when the person speaks.
- **The Messages.** The person's Message is the text of everything they said since the last handover. It may open with a word the voice model already answered by itself, and nothing said is left out. The Agent's Message is what the Agent wrote. The voice model speaks that in its own wording and may leave part unsaid, so the Agent's Message is the record of what it did.
- What the voice model says by itself is not a Message and is not kept.
- In a Call the Agent is told it is being heard: it writes short answers, offers the rest, and always says what it changed.
- **No sound is kept**, anywhere.
- **Who carries it.** The Context's object sets the Call up with the voice key, which never reaches a Device, and with the voice model and its instructions, which the Device cannot change. Sound travels between the Device and the voice provider. The Device follows the text of what is said and the handovers on its own channel to the provider, sends each request to the object as it would a typed Message, marked as spoken, and passes the Agent's answer back to be spoken, under that handover, split at sentences into parts the provider takes: the Agent's Message names the person's Message it answers. `list_messages` says whether there is a voice key, and the Device offers to start a Call only with one and with an Agent. The object lets the Device send the provider only the Agent's answer, or, when there is none, what Praxis says in its place, and the end of the Call. The object holds no connection to the provider during a Call. The Device ends a Call at the provider itself, waits to hear it closed and says whether it did when it reports the end. The object attaches to the provider's side channel only to end a Call the Device has not, and drops unread every sound it is sent until the provider says the session has closed. At the cap it first gives the voice a sentence to say, outside any handover, that the cap is reached and the Call ends.
- **Entries.** The Agent records an Entry in a Call as it does when the person types: without needing a cue, saying what it recorded. The Entry uses the text of what the person said, with the person as Author. A mishearing is fixed by the person's edit or by a Held Change, which is tapped as always.
- **Talking over the Agent** stops the speech and nothing else. The speech stops as soon as the voice model yields, which may take a moment, since the provider offers no way to cut it off. A Run that has started finishes and its writes stand.
- **Ending.** The person's tap; the screen switched to another Context, by the switcher, which says so before one is chosen, or by any other way the person changes the Context shown, such as a Notification's tap, a Context made or retired, or an Export restored; leaving Praxis (tab hidden, screen locked, network gone); about two minutes of silence, in which neither the person nor the voice says anything, an answer awaited that long included, which the Device checks with each sign of life; the cap, saying so first; another Call starting; its Device silent; the provider ending it, at its two-hour session limit or by its safety filter. The Device ends a Call on the first four, the object on the next three. A Call the Device ended with no network, the network gone or the object not reached, keeps its end on the Device, which reports it, and when it ended, once the network is back: its record says how and when it ended, and it is counted until then, even when the object, hearing no sign of life meanwhile, has ended it first. The Device's time is taken no earlier than its last sign of life, or the Call's start before any, and no later than the object's own end or the report's arrival, the object's clock being the one that counts, so a Device's clock running slow never counts a Call short; a Call it moves back into the month before is counted out of the month the object's end fell in too. An ended Call is never resumed by itself, and the Conversation's foot says why it ended, from the Call's record, unless the person's tap or a switch ended it. That Notice is about the last Call, so it goes once the next Message is sent or the next Call starts, and stays with no network, where the network's loss may be what it explains. While a Call goes on, the Device keeps its screen awake, so it does not lock by itself in the middle of one; a Device that will not keep it awake has the Call all the same.
- **One Call at a time for the Deployment.** Starting another ends the first: once it is set up, its Context's object tells the Deployment object, which names it the Call going and has the first one's object end it at the provider, so of two started at once the later stands. The Device of the first learns of it from its next sign of life. On the Device in the Call, the Conversation's composer gives way to the Call's controls: end and mute. Mute turns off the Device's microphone, and the Call goes on and is counted. A Message typed elsewhere meanwhile is answered in writing only. A Call is carried by the tab that started it: another tab of the same browser shows no Call, but its composer and its Call button as ever, and a Call started there ends the first as any other Call does.
- **Counting.** A Call's time is counted by the object's own clock, from setting it up until the Device's end as it reports it, against the cap at a price shipped with the code, on top of the Runs it starts. It is counted at one rate: Praxis never puts a Call on the provider's cheaper standby. A Call going as a month turns counts in each month for its time in it, so the new month's cap ends it, and no Call counts past the provider's two-hour limit. Whole seconds are counted, a part of one as a whole, as the provider bills. The Device sends a sign of life every 15 seconds (`note_call_alive`), and with each the Call's cost so far is reported to the Deployment object, which answers whether the cap is reached. When none comes for 45 seconds, by the object's alarm, or the cap is reached, the object ends the Call at the provider itself. A Call leaves a record with no words: when, how long, what it cost and why it ended, the provider's own reason when it ended the Call. `end_call` and `note_call_alive` answer with it.
- **Failures.** When a Run fails in a Call the voice says so and the usual Notice sits under the person's Message: the Device gives the voice the Notice's words under that Message's handover, in place of an answer. A Message refused, as at the cap, has the voice say why under its handover in the same way. When the voice provider fails, ends the Call itself or the connection drops, the Call ends with a Notice that is not a Message. A refused voice key is a standing Notice in every Context until a Call is set up.
- **The voice key** is a second optional key for a second provider, kept like the first. Without it there is no way to start a Call and nothing looks broken. Without the Agent's key there is no Call either. The voice model is not part of the configuration: it is fixed in the code beside its price and its instructions. Praxis ships one, GPT-Live-1.2 (`gpt-live-1.2`), at $0.05 a minute. Another voice model is a release. What the provider documents of it, and what it leaves unknown, is in `docs/gpt-live.md`.
- What is said in a Call reaches the voice provider and whatever it keeps for its own monitoring. Praxis never asks it to store a session. Setup says this where the key is given.
- Nothing unprompted speaks. A Call is not a tool, so a Connection can neither start nor see one.

## 7. Connections: Praxis as an MCP server

ADR 0003, 0005, 0007, 0009, 0010. Glossary: Connection.

### 7.1 Sign-in

- Every caller signs in through Cloudflare Access managed OAuth: the person's browser, a hosted client and a local one. Web and MCP share one hostname behind one Access application. The Worker holds no OAuth code and no keys, and verifies the Access token on every request.
- There is no static credential. A caller with no browser to sign in through cannot connect.
- Access signs the token of a client it signed in through managed OAuth with an `oauth` claim, whatever its value, and a browser's without it. Under `/mcp` the Worker serves only a token with the claim. Everywhere else (the screen, its files, the tool endpoint and the live channel) it serves only a token without it. Either one in the wrong place gets a 403 saying which address is for what, and nothing is routed. These checks follow the checks of the sign-in and the address, which answer first. Cloudflare does not document the claim, so a renamed one refuses MCP instead of opening the screen's tools to a client. The Worker logs a refusal on MCP as `missing_on_mcp`, at warning level, and one elsewhere as `outside_mcp`, with no value from the token.
- Only the person's Google address signs in: one address, never a list or a Workspace domain. The Access policy lets in that address alone, and the Worker is given it too and refuses any request whose token carries another address, or none, and every request while it was given no address of the person's. Signing in again would hand back the same account, so this is no lapsed sign-in: the Worker answers a 403 with a page saying the Praxis belongs to another Google address and a link to sign out of Access, which the screen opens itself again onto, and an MCP client gets the same. It logs why as a result code, never the address itself.
- The clients the spec promises are Claude's apps, ChatGPT and Claude Code. Another hosted client works only once the person lists its redirect address.
- Praxis serves only the stateless 2026-07-28 protocol over Streamable HTTP. No sessions, no HTTP+SSE. Older clients are refused.

### 7.2 A Connection

- The person makes a Connection in Praxis: a name, one Context, and whether it is limited to reading. Praxis gives an address under `/mcp` holding an opaque id, which the person pastes into the client. The address is not a secret.
- The request path alone tells the Worker which Connection is calling. Nothing in the token does.
- Whatever signs in as the person through an address is that Connection. One address pasted into two clients puts both under one name. One client may hold two Connections to two Contexts.
- Praxis does not record which client calls through a Connection. Each client is given its own Connection, so the address tells them apart, and every caller signs in through Access as the person.
- The Context is fixed for the Connection's life. Reading-only is the one thing the person can switch afterwards.
- On every call the Worker checks the Connection in the Deployment object, so ending one or switching it to reading only takes effect on the next call.
- A call to an ended Connection and a call to an address that never existed get the same refusal, which says to make a new Connection in Praxis.
- Retiring a Context ends its Connections.
- The Connection's name is the Author of what it makes and is kept after it ends. `list_connections` leaves an ended one out unless the ended ones are asked for, as search's Author chip asks (section 8.4), and then lists it in its place, marked ended. Settings list only those not ended.

### 7.3 What a Connection gets

- The Context tools of section 4.10 under the same names and schemas, per its column. A held call is refused. Nothing is made or renamed for MCP.
- It reads and writes an Entry's words as typed. The tools' descriptions say the words are shown as Markdown and name the set. Words are never checked or refused for their Markdown.
- Tools only: no resources, no prompts. Read-only and destructive hints come from the tool's metadata.
- It is never offered the Conversation, Run records, a Call, Standing marks, or the cap. No tool it calls starts a Run, so it sees nothing of an outage.
- Every call from a Connection is kept for 90 days, reads included: the tool, the time, the result code and how many records came back, never the text of its arguments or results. A name that is no tool of Praxis's is kept as none, since it is text the Connection sent. How many records came back counts the Entries, Tasks, Projects and Persons in the answer, each once: a Project in Attention's Due and in its Projects is one, and a future Occurrence in the weeks ahead is none, since it does not yet exist. The record is pruned by the Context's alarm, and `list_connection_calls` gives it to the person's hand, newest first, narrowed to one Connection or to reads if asked. A Context stuck on its upgrade serves nothing and keeps nothing of the calls it refuses (section 11).

## 8. The PWA

ADR 0013, 0020, 0022. The layout is from [The main screen when conversation is primary](https://github.com/nuntz/praxis/issues/12).

### 8.1 The main screen

Three peers, none hosting the others: **Attention**, the **Journal** and the **Conversation**.

| Width | Layout |
|---|---|
| Desktop | Three columns: Attention left, Journal middle, Conversation right. |
| In between | Journal and Conversation side by side, the Conversation never wider than the Journal. Attention is a layer over them, opened from a button in the top bar that carries its count. |
| Phone | Three bottom tabs: Attention, Journal, Agent. It opens on Attention. |

- The Context switcher is in the top bar at every width. While a Call goes on, its list says that switching ends the Call (section 6). Its list is a menu, the current Context checked in it, with the keys of the screen's other menus: opened by a press, Enter, Space or Down on its button, it puts the focus on the current Context; Up and Down move along the Contexts, wrapping, Home and End go to the first and the last, and a letter to the next Context whose name starts with it, cycling through those that do. A choice and Escape put it away, the focus back on its button. No key opens it from elsewhere on the screen, and no key switches Context from there. Its list closes when the focus leaves it and its button, as Tab takes it on, on a press outside them and when Attention opens, and the focus stays where it went. Settings opens from the top bar too, as a screen of its own (section 8.6).
- **A Release ready** shows in the top bar as "New Release · Reload" (section 8.8): just before Settings on a desktop, or before Done in Settings; below 1200px, in between as on a phone, on a line of its own under the top bar, with its full words, as "On a Call" takes one in Settings, so the Context switcher keeps its name, and the line appearing moves nothing on the bar. A line under the top bar, a Release ready's below 1200px, the network gone, the Offline Copy shown, the count of Unsent writes, the Offline Copy switched off elsewhere, a sign-in lapsed or a problem, pushes the columns down as it appears and gives the room back as it goes; they stack in that order, as many as there are, and nothing on the bar moves.
- **Attention in between.** Opening it moves the focus to its heading, read out with its count. While it is open the Journal and the Conversation are inert, out of reach of Tab, a pointer and a screen reader, and only Attention and the top bar are live. A press on either closes it, returns the focus to its button and does nothing else. Its Close, Escape and its button each close it and return the focus to its button, Escape with the focus in it or anywhere in the top bar, once the switcher's own Escape, which puts its open list away, is spent; `r` and `m` close it and give their composer the caret (section 8.11). The Context switcher and Settings close it first, then do what they do, so a Context switched to shows with Attention shut. A Task's or a Project's page pushed inside it goes back with Escape, as at any width.
- **The Attention tab, tapped while it is shown, goes back to its list.** On a phone it closes every page open over it at once, as Back does, and the focus goes to the row the first was opened from. While a change made from a page is on its way it does nothing, as Back does (section 8.3).
- A change the Agent makes shows in the other two columns as it happens, patched from its Effects.
- **The newest is where the person types.** The Journal and the Conversation keep time order, oldest first, and open at their newest, beside their composer. They stay there as more arrives. Scrolled away from it, a column stays where the person is, and a pill above its composer, "Jump to latest" with a count of what arrived and is still there, takes them back: an Entry that arrived and was then deleted elsewhere is not counted. In the Journal what arrives below the newest seen is counted, so the count is what Jump to latest shows, and an Entry placed among older ones by its time is not; in the Conversation an answer placed under the Message it answers, above the newest, is counted too. The person's own send always brings what they sent into view. An answer taller than the column arrives with its top in view, beside the column's top, as it is written and once whole, and is read down from there; opening the Conversation still lands at its end. Opening or closing a fold, as a Run's, keeps the column where it is.
- **Days.** Both are parted into days, "Today", "Yesterday", then the weekday and the date, by the Context's time zone, the zone their times are shown in.
- **Empty.** A Journal with no Entries says "Nothing recorded in *the Context's name* yet.", and a Conversation with no Messages, cleared ones included, "Nothing said to the Agent in *the Context's name* yet.", each in one line centred in the column. Under the Journal's, a step smaller, it says what the first Entry's words can hold: "Start a line with [] for a Task. Type @ to mention a Person, # to reference a Task or Project." While the search is open over it on a screen too short for both, as a phone held sideways, and no earlier Entries are left to show, each of the Journal's two shows whole or not at all, and the column does not scroll. With no network the Conversation shows only that it needs one (section 8.8), and a search that finds nothing says so in its own words (section 8.4). Attention with nothing in it says "Nothing is open to act on."

### 8.2 Composers

- The Journal's composer records an Entry with no Run. The Conversation's composer sends a Message to the Agent. Where the person types decides what happens. No composer offers both sends.
- Attention has no composer.
- Both composers name their Context, so the person sees where they are about to write before they write: the Journal's label says "In <Context>" and the Conversation's "To the Agent in <Context>", at every width, so a cut takes the end of a long name and never the whole of it. The fields are named "Record an Entry in <Context>" and "Message the Agent in <Context>". Both composers carry the Context's accent colour (section 8.11).
- **At rest a composer is one line**: with nothing written, no Follow-up chosen, no Project aimed at (section 8.4) and the focus elsewhere, it shows its label where the words will go and its send at its end. Focused, it opens to its two lines at once, with no animation, since it is reached many times a day. Open, its field is as wide as the composer, so a draft wraps as the Entry it becomes, and its send takes a row of its own under the field, at its end. As the words run past two lines it grows with them, up to 40% of its column's height, of what is shown of it above a phone's keyboard, and then scrolls within itself. That ceiling is measured again once the keyboard settles, as it opens, changes to emoji or dictation, or its predictive bar comes or goes, as an Entry's page is. On a phone's width, a screen under 370px tall, as a 1280px window at 400% zoom is, whatever it shows, Attention and Settings too, or one too short for the column to hold its header and its open composer, as drawn, between the top bar and the tabs, scrolls as a page, its column as tall as the screen, never under 320px nor shorter than its header and its foot as drawn, so the focused composer, its send included, is never under the tabs. Where there is a pointer, a composer keeps the focus once Record or Send is pressed, ready for the next Entry or Message; on a touch screen it does not, so the keyboard closes and the composer folds back to one line. In the Conversation's composer, where there is hover, Enter sends and Shift and Enter starts a new line; where there is none, Return starts a new line and Send sends, so a Message typed on a phone can hold several lines. Return that confirms an input method's choice never sends: not while it composes, nor in the moment after its composition ends, as desktop Safari ends it before the Return that confirms it.
- **Escape leaves an idle composer.** In either composer's field, Escape that nothing else takes, with no `@` or `#` picker open and no input method composing, nor in the moment after its composition ends, moves the focus to the composer's box. The box is focused by the screen alone, with no Tab stop of its own, and shows the focus ring as any focused control does. The draft, its links, its Follow-up and its aim stay as they were, and the composer stays open while its box has the focus, folding as the focus leaves the box as it does when the focus leaves the field, and, after a press, only once no further press of a double-click could follow, so the column does not move between its clicks. The box is no field, so the main screen's keys work from it (section 8.11), and `r` or `m` gives its field the caret back where it was. Tab from the box goes back into its field, Shift and Tab to what comes before the composer, and a second Escape there does nothing: it closes no Task's or Project's page and ends no search. With a picker open, Escape shuts only the picker, and the next Escape leaves the field. This holds at every width; on a phone Escape comes only from a hardware keyboard. Escape in an Entry's page, its editor and its add-a-Task field included, still closes the page (section 8.4).
- **The Conversation's composer takes out only what it sent.** While a Message is on its way its words stay in the field, and the person can type on; once it is accepted, only the words sent leave the field, and what was typed meanwhile stays, the caret where it was. Words sent that the person changed meanwhile stay too, changed. Refused, all of it stays. Its draft is held by the Conversation, not by the composer, so it comes back as the composer does: after the network, a Call or the cap. It is held in memory only (section 8.8), and nothing of it is sent but by the person.
- **The Journal's composer empties as it sends.** The moment Record, or Ctrl or Cmd and Enter, sends an Entry, its words, its links, its Follow-up and its aim go with it, and the next Entry can be written while that one is on its way. What was sent is held until the answer. Refused, it comes back to the composer with its links, ahead of anything typed since, a blank line between, and its Follow-up and aim come back unless others were chosen meanwhile. Several refused come back in the order sent: the composer keeps where those put back end, following the person's edits as a link does, and puts the next after them, after any words typed on straight after them, at the next blank line; sending clears it, one refused in another Context goes ahead of them, and an edit across it loses it, the next then going ahead of everything; an Entry kept Unsent is as any is (section 8.8). An Entry sent while one is on its way waits for it, then goes, so Entries sent in quick succession are each made once, in the order sent.
- The Journal's composer keeps its draft when the person switches Context, so the Context can be changed before sending. A link in it is to a record of the Context it was picked in and stays there, and the composer says so. A draft is not stored: it goes with the screen. An Entry on its way when the Context is switched, and refused, is never lost: its words, links, Follow-up and aim go back into its own Context's composer, ahead of anything there, in the order sent, and the refusal is said on coming back to that Context.

### 8.3 Attention

Attention is what in the current Context is open for the person to act on. It is derived by rule, with no judgment by the Agent, and works with no key.

The column is composed by the screen from four sources, in this order:

1. **Unsent writes the server did not accept** (section 8.8). Only the Device knows them.
2. **Standing Notices**, from `list_notices`: a refused key, the cap reached or 80% passed, no good Backup for three days, a Context stuck on an upgrade, a Brief or Review that could not run.
3. **Held Changes**, from `list_held_changes`.
4. **The sections of `view_attention`**, below.

`view_attention` is one view. It holds Tasks and Projects only, derived from the Journal, and returns the same to every caller. A Connection therefore sees nothing of the cap, the key or a Held Change through it. Its sections, in order:

| Section | Holds | Order |
|---|---|---|
| **Due** | Every open Task that is Overdue or due today, whatever else holds for it, and every open Project that is. | Oldest Due Date first |
| **Newly actionable** | Actionable Tasks whose wait ended, whose Defer Date came or that were taken back in the last seven days. | Newest first |
| **Delegated** | Every other Delegated Task that is neither Waiting nor Deferred, with the Person and the day it was Delegated. | Oldest delegation first |
| **Projects** | Every open Project, with its count of actionable Tasks, flagged when it has no open Task. Opening one shows its page, with its Tasks. | By name |
| **Loose** | Every other actionable Task with no Project. | Oldest first |

- A Task appears once, in the first section it fits. The rule covers Tasks only: a Project in Due appears as itself and is still in Projects, and its Tasks are placed by their own dates.
- A Waiting or Deferred Task that is not due is not shown. It is reached through its Project, its Entry or search, and arrives in Newly actionable when it comes up.
- A Task comes up when the last thing keeping it from being actionable ends: a wait released or stopped, a delegation taken back, or its Defer Date coming at the start of that day. Only what ended since it was last reopened counts, and a Defer Date counts only for a Task made before it came, since one made on or after it was never Deferred. It is listed for the day it came up and the six after, with why and when.
- Seven days is in code and is not a setting. It decides only how long a released Task is listed apart.
- **Due's heading carries its count**, the one the tab and the top-bar button show. With nothing due and something else in Attention, "Nothing due today." is said under the heading; with nothing from any of its four sources, no standing Notice among them, only "Nothing is open to act on." is said, for the whole column.
- There is no "due soon" in Attention. The weeks ahead are another view, `view_ahead`, opened from the Due section, which shows for it even with nothing due, and shown in Attention under it, a heading for each day. It is not a fourth peer. Its Tasks are Attention's one-line rows, finished from their round control as in Attention, with no chevron and no page, and a Project opens its page over Attention, as its row there does, Back returning to it in the weeks ahead; an Occurrence not yet existing is marked as not made yet and has nothing to finish. A Task's row there leads with why it is on its day: "Due" or "Deferred until", whichever of its days it is listed under, with no day, since the day's heading gives it, so a Task listed on both says "Deferred until" under the one and "Due" under the other. That mark is never cut nor left out, and comes before every other, Overdue too, which the Task's row in Due shows; heard, it comes first, the rest following in their order. A Project listed on its Due Date keeps "Project", and an Occurrence still to come "Not made yet". After the last day a line says how far the weeks ahead reach, "That is the next 4 weeks.", from the days the view covers, with Hide, which shuts them and puts the focus on what opened them; with nothing ahead it follows what they say in its place. They open inside the Due section, so this is where the rest of Attention starts again.
- Nothing in Attention says what has gone quiet. That is the Agent's judgment, said in a Brief or a Review (section 5.4).
- **The count** on the Attention tab, and on the top-bar button at middle widths, is the refused Unsent writes, the Held Changes and the Due section. Nothing else is counted.
- A Task is finished from wherever it is shown: Attention, the Entry it hangs off, or search (section 8.4). Each is its round control, which reopens a finished one, through the same tools. In Attention, the weeks ahead and the pages over them, while the finish or the Reopen a round control sent is on its way, the control is busy, not disabled: it keeps the keyboard's focus, a screen reader is told it is busy, and a press sends nothing more. Once the answer is in the focus is still on it, on a Project's page and a Task's, and after a change refused; a finish made from a row of Attention or the weeks ahead hands it to the said line's Reopen (below).

**Rows and pages.**

- **A row is one line**: its round control, its title, a second line only when the title is long and cut there, then one mark at its end. That mark is, in this order, the Due Date with Overdue, Due today, why its section shows it (as "Wait ended" and the day), the Person it is Delegated to and the day it was, the day it is Deferred until, Waiting, or its Due Date; in the weeks ahead a Task's row leads instead with the date it is listed on, "Due" or "Deferred until" with no day, before all of these (above). Why its section shows it says "today" on the day itself. Recurring, Waiting and Delegated, when not that mark, are small signs before it. The person's words lead: the title keeps about 7em of the part of the row that opens it, and where the marks would take it below that, the signs are left out first, since its description and its page still say them; then the mark takes a second line. Overdue and due today are never cut and never left out. Where a mark that is never cut nor left out still runs past the row, as at a large text size on a narrow phone, it goes under the title, at the row's end, the title taking the row's width. Any other mark takes at most 40% of the row, measured from the part of the row that opens it, the row less its round control, and is not what leaves the title cut in its two lines: past either, it takes a second line, and gives way no further than saying nothing, as no mark is cut until it does. A count and a one-word state ("Waiting", "Finished", "Dropped", "Needs a next Task", "Project") are never cut and never left out. A mark with a day, why its section shows it, the day it is Deferred until or its Due Date, is shown whole or not at all. A Delegated mark keeps its day and cuts the Person's name after a whole word with an ellipsis, "Prof. Dr.…, 28 Nov", never to part of a word or to initials, its 40% held by the name; where not even the name's first word fits, the day stands alone beside the sign for Delegated, and never is the row left saying nothing of it. That 40% is not of the whole row, since no row is a size container: one locked iOS Safari up while its marks were laid out again. A screen reader is told every mark, apart: "Due 26 Nov, Overdue, Delegated to Priya since 28 Nov", with nothing trailing, as the Journal and search tell a Task's marks. A Task's page and a Project's tell theirs so, "Project, Due 13 Dec, Needs a next Task or finishing", and an Occurrence still to come its title, then its marks apart: "Water the plants, Not made yet, Due 14 Dec". A Task's marks give a day as "3 Dec", with the year only when it is not this year, in Attention, the Journal, search and the pages alike, whatever the Device's locale; the date fields keep the browser's own picker. The round control is named with the title, and the rest of the row, which opens its page, "Open “<title>”" followed by the mark it shows, so the two are told apart and every word shown is in the name; its description says the other marks, so the one shown is heard once, but for Waiting and a Delegated mark, which the row shows without what it waits on, the word Delegated or a name cut, and which its description says whole. A Project's row shows its name and one mark: Overdue, due today, "Needs a next Task", or its count of actionable Tasks; listed for its Due Date and neither Overdue nor due today, as in the weeks ahead, "Project". While it is flagged for having no open Task, its description leaves its count out, since the flag says none is actionable: "Project, Needs a next Task or finishing", never "0 actionable" beside it. Listed for its Due Date, in Due or the weeks ahead, its row still shows that date or "Project", and its description says the flag all the same: "Project, Needs a next Task or finishing" in Due, "Due 13 Dec, Needs a next Task or finishing" in the weeks ahead.
- **The rows are one Tab stop.** The rows of the sections, Due to Loose, are one Tab stop together, across their sections: a row's open button, or its round control where it has none. Up and Down move to the row before or after, across sections, Home and End to the first and the last, and nothing wraps; Left and Right move between a Task row's round control and its open button. The stop is the row focused last: the first as Attention opens afresh in between or the Context switches, the row a page shut gives the focus back to, and, as the rows change, wherever the focus is handed on (below). `a` and the skip link land on Attention's heading, read out with its count, and Down from it enters the rows at the stop. Unsent writes, Notices, Held Changes and the weeks ahead keep their own Tab stops. The rows stay lists under their sections' headings, with no grid or listbox: only which control takes Tab moves, so a screen reader reads them as before.
- **Keys on a row.** With the focus on a Task row's round control or its open button, in the sections, the weeks ahead or a Project's page, `x` does what its round control does, and the focus goes where a finish from the round control sends it. Enter on its round control opens its page, as its open button does, where the row has one; in the weeks ahead it opens nothing. A Project's row takes no `x`. How the keys are read is in section 8.11.
- **Opening a row shows its page**, over the whole column, which stays as it was underneath. The page comes in from the side, as every page opened from it does. Back, or Escape, returns to the row, the focus on it; from a Task's page opened from a Project's page, to that Task's row there. Escape in a title or name field with something typed puts back what it was and goes no further; the next Escape goes back. A choice the page needs opens as a page on top of it, pushed in from the side; back returns. Each page, a choice's too, is an entry in the browser's history at the main screen's own address, and has no address of its own, since its record belongs to a Context and may be gone by the time an address is opened again (section 8.6). Going back through history, by the browser's Back or an iPhone's edge swipe, closes the top page as its Back does, the focus on what opened it; a page closed any other way, by its Back, Escape, the Attention tab, a change made from it, its record gone elsewhere, or a switch of Context that closes every page, takes the browser back over its entry, so a later Back never reopens a page or leaves Praxis. Forward after going back opens no page again: the entry is the main screen's from then on, as it is after a reload. Each page has a heading under Attention's, the Task's title or the Project's name, there for a screen reader, since the title is drawn as the field it is changed in.
- **A page whose record went elsewhere closes.** When its read finds the Task or Project no longer in the Context, the page closes, back to the page it was opened from or to Attention, and the line at the top says where it went. Deleted, as in another tab, it is in the Trash, whose read says so: "“<title>” is in the Trash" with Restore, as a delete made from the page does. Gone any other way, as moved to another Context, with its Entry or by itself, it is "no longer in this Context", with nothing to undo here.
- **A Task's page**: its round control and title, the title changed where it is shown; every mark, Finished in words, and, opened from a Newly actionable row, why it came up, in the row's words, since that is Attention's to say and no page opened elsewhere says it; its Due Date and Defer Date, each set as it is picked and cleared by emptying it; its Recurrence, with its next Occurrence's days under it (below); who it is Delegated to, with taking it back; what it waits on, each wait stopped from there; its Project, with taking it out of one; turning it into a Project, which opens the new Project's page; dropping and deleting it; and the words of its Origin Entry, rendered as the Journal renders them, its first lines, about eight, cut where more lies beyond with an edge saying so, under "From its Entry", which opens that Entry in the Journal as a search hit's title does (section 8.4): on a phone the Journal's tab is shown, in between Attention's layer closes, and the page stays as it is. A Task at an end is reopened or deleted from its page.
- **A Recurrence is picked from those its Due Date gives**: every day, every week or two on its weekday, every month on its day, every year on its date, or a week or a month after it is closed; or none. A rule set otherwise, as by the Agent, is shown as the Task's own. A Task with no Due Date is asked for one first.
- **A recurring Task's page says when its next Occurrence is due**, under its Recurrence, and the day it will be Deferred until: "Next due 8 Mar 2028, Deferred until 2 Feb 2028." The days are those closing it would give (section 3.5). Where they hang on the closing day, for an interval or a schedule on an Overdue Task, it says the day it reckons from: "Closed today, next due …", today being the Context's. With no Defer Date, or one that has come by today and so would defer nothing, it ends after the Due Date. It only informs: it asks nothing, and no row says it. Finished Unsent, the Task's page says none, since nothing that would follow is shown (section 8.8).
- **A Project's page**: its name, changed where it is shown; its Due Date; moving it to another Context (section 3.9); its Tasks, each opening its own page; finishing, dropping and deleting it, saying how many open Tasks an end drops. A Project at an end is reopened from its page, its Tasks dropped with it staying so.
- **Write its next Task.** An open Project's page with no open Task offers "Write its next Task". A Task is made only with an Entry, and a Project has no Entry of its own, so it opens the Journal's composer aimed at the Project, for one Entry (section 8.4): on a phone the Journal's tab is shown, in between Attention's layer closes, and the composer has the caret; the page stays as it is. Every Task the aimed Entry makes is put in the Project with `move_task` once the Entry is recorded. One that makes no Task is recorded as any Entry is, and nothing more is said. A Task made and not put in the Project is said at the top, as a change made from a page is, "“<title>” was made but not put in <Project>.", with Try again, and nothing is undone. The aim is the screen's intent, not a rule of the model: a Reference to a Project puts nothing in it, and an Entry written any other way is recorded as now. With no network it is not offered, and the page says it needs the network.
- **What leaves the column is said** at its top, on a line always there above the list and so always in view, wherever the list is scrolled: empty at rest, it takes no room, and while it says something it is drawn over the list's top, so what it says never moves the rows, and its words are announced as they change. What it says stays until another change replaces it, with the way back where there is one: a Task or Project dropped or finished is offered Reopen, one deleted Restore, and a Task set Waiting, not due, is said to leave Attention until the wait ends. A Task finished from its row, in Attention or the weeks ahead, is said there too, and the focus goes to its Reopen, or to the line where it has none, with the list left where it was scrolled. A recurring one, once its finish is in, is said with its next Occurrence's Due Date and the day it will be Deferred until, "Finished “…”. Next due 8 Mar 2028, Deferred until 2 Feb 2028.", and no Reopen, since reopening it would leave two open (section 3.5); while its finish is Unsent, Reopen undoes it, as it does any finish Unsent (section 8.8). With no Defer Date, or one that has come by today, the Context's, and so would defer nothing, what is said ends after the Due Date. A Reopen is said there too, "Reopened “<title>”.", and the focus goes to the row it brought back. A Project moved says where it went. A Project reopened leaves its Tasks dropped, as section 3.6 says, and a Project finished or dropped with open Tasks says so beside its Reopen. A change refused from the column is said there too, in place of what the line said, with Try again (below).
- A Task moves to another Context only with its Entry, from the Journal (section 3.9), so its page offers no move.
- Each of these needs the network and says so, as every write but recording an Entry and finishing a Task does (section 8.8). With no network a page shows its Task or Project as Attention holds it, and a Task's round control finishes it as anywhere else.
- While a change made from a page is on its way, the page stays where it is: nothing on it goes back or opens until the answer is in. Going back through history then leaves the page open, and its entry back in place.
- **A change refused on a page is said there until the person's next change or the page shut.** A change from a Task's or a Project's page that is refused, as a Drop, is said at the top of the page until the person's next change from the pages, accepted or kept Unsent, a round control on a Task's page or on a row of a Project's page among them, or until that page is no longer the one shown: another opened over it, Back, the Attention tab, or the pages closed. A refusal that comes once its page is no longer shown, as a date sent as Back left its field, is said on the page then shown, so it is heard. A read of its record landing meanwhile, as a change made elsewhere brings, leaves it said, and so does a read that fails, said there in its place until a read is shown or the page shown is of another record.
- **A change made elsewhere**, in another tab, on another Device or by the Agent, leaves the focus on the row it is on while the row stays, moved to another section too. Once a read takes away the row the focus is on, the focus goes to the row now in its place, else the one before it, else Attention's heading. Nothing is said for it: the change was not the person's.
- **A change refused is said until the person's next change.** A change from Attention or the weeks ahead that is refused, as Reopen on a finish still on its way, is said on the line at the column's top, in place of what it said, with Try again, which sends the change again, until the person's next change from the column, accepted or kept Unsent: from its line, a row of either list or a page opened over it; a read landing meanwhile, as a change made elsewhere brings, leaves it said, and so does a read that fails, which is said in the list's flow above the sections, "Attention could not be read." or "The weeks ahead could not be read.", with Try again, which reads again, until a read is shown, the rows of the last read staying under it.

### 8.4 The Journal

- Entries in time order, opening at the newest (section 8.1), each with its Tasks, its links, an edited mark where its words have changed, and its Follow-ups. Each link takes a remove, which removes that one link and leaves the words as they are. The Journal's line says what was removed, with Put back. Its links stand in the order of their places in its words, those with no anchor after them, so one put back is where it was. Put back is offered while the Entry's words are those its link was removed from. On a desktop a hairline parts one Entry from the next. On a phone each Entry is a card. An Entry is shown whole, never folded, whatever its length.
- **A Task under its Entry** is the Task row: its round control, its title, its marks, and its calendar button at the row's end, which sets its dates in place. Its round control alone finishes it, or reopens a finished one, as in search: a target of its own, 44px on a touch screen, the title's own target beginning where it ends. Its title opens its page in Attention, as a Run's fold opens a Project's (section 8.5): on a phone Attention's tab is shown, in between its layer opens, and the Journal stays where it was. The control is named with the title, and the title "Open “<title>”", as Attention's row that opens the same page. On an Entry's page, where the Journal is out of reach and leaving asks first while words are not saved, a Task's title is only shown, and there too its round control alone finishes it, so a tap on a title never finishes a Task.
- **An Entry's actions**, Edit, Add a Task, Follow up, Standing, Move and Delete, are not shown with every Entry. Where there is a pointer they are a toolbar on the Entry while it is hovered or has the keyboard's focus, drawn over it so nothing moves and never over its marks, Standing, Move and Delete behind its More button, where Standing's word shows, since only a well-known action stands as an icon alone. On a touch screen they are a menu behind one button on each Entry. In either menu a hairline stands above Move, so Move and Delete, which take the Entry away from where it is, are apart from the rest; it is drawn, not heard, so the menu's items and their order are the same to a screen reader. Either menu is drawn above everything, beside its button, and opens upward where there is no room for it below. Open, it follows its button as the column moves, and keeps the side it opened on while that side has room for it, so an Entry arriving never swaps what is under the finger. The toolbar is one Tab stop, the button last focused in it, and Left, Right, Home and End move along it, as a toolbar's own keys, not the screen's (section 8.11). Up and Down on an Entry's actions move the focus to the Entry before or after, across days: on the toolbar to the same place, the same button or More where that one is disabled or missing, and on a touch screen to its one button. The Entry is scrolled into view as any focus is. At either end they do nothing, and never show earlier Entries; in an open menu they are the menu's. Tab still goes from the toolbar to the links in the Entry's words. On an Entry's actions, the toolbar or a touch screen's one button but never its open menu, `e` is Edit, `f` is Follow up, and Delete or Backspace is the menu's Delete, which asks nothing and hands the focus on as that Delete does; an action disabled does nothing on its key. An Unsent Entry's actions take no key, since its Edit opens an editor in place rather than the Entry's page, and its Discard is no Delete: nothing of it goes to the Trash. The edited mark and the Standing mark are always shown, the Standing mark heard with what it means. Follow up puts the focus in the composer, which names the Entry, scrolling the Journal only as far as keeps that Entry's head in view above the composer as it opens; that Entry is marked "Being followed up" until its Follow-up is sent or the composer is told it is not one. An Entry deleted is said under the Journal, as Attention says a Task deleted (section 8.3), "“<summary>” is in the Trash.", the summary as a Follow-up names it, with Restore, until another change replaces it, and the focus goes to Restore. An Unsent Entry discarded is said nowhere: it never reached Praxis, and is not in the Trash (section 8.8).
- **What the Journal says and names.** Beside the lines it shows, a polite status out of sight says what it shows but does not say in words: "Recorded in <Context>." once an Entry is recorded, "Restored." once Restore succeeds, and, scrolled up, the Entries that arrive below, once each time their count changes, "2 new Entries.". An open `@` or `#` picker says how many it offers and how to choose, "3 Persons. Up and Down to choose, Enter to pick.", or that none holds what was typed. One that offers nothing at all, not even a new one, says so on the screen too, where its choices would be, so `@` in a Context with no Persons yet says "No Person to choose. Type a name after the @ to make one." rather than opening nothing; with no network, where none can be made, it says only that there is none. The Follow-up chosen and the Project aimed at are heard with the composer's field, and an Entry's page's "Saved" is a status always on the page, so it is said. Each day's caption is a heading over a list of its own Entries, so the list counts its Entries alone; "Follow-ups" inside an Entry is a heading a level under it; and an Entry is named by its time and its day, "Entry at 10:12, 28 Nov", where the focus lands on it, as after Restore and a Follow-up's link.
- **What goes hands the focus on.** What removes itself, or turns itself off, as it is pressed passes the keyboard's focus on, so the next Tab goes on from where the person was: Mark Standing and Unmark Standing leave it on the button their menu opened from, More or a touch screen's one button, with nothing turned off under it; Jump to latest puts it in the composer, with no scroll, as do "Not a Follow-up" and "Not for this Project"; the Move form's "Keep it here", and Escape, which closes the form as it closes the menu it was opened from, put it back on that button, and "Move it" on the line saying where the Entry went, the form saying it cannot be pressed while a move is out rather than turning off; "Show earlier Entries" puts it on the newest of the Entries it brought, scrolled only as far as its ring needs to be drawn whole, or not at all when it is taller than the room its column shows it in; and an Unsent Entry's Edit puts it in its editor's field, the editor's Save and Cancel back on Edit, and its Discard on the Entry now in its place, else the one before it, else the composer; in search, each "Show more found", whether it stays or goes, puts it on the first hit its page brought, in the list's order, and a Project or a Person found, which leaves the list, on the chip it set; in Settings, the tap that switches to this Device's time zone puts it on the Context's time zone field, and the switch that turns the Brief or the Review off takes it from the Time or the Day that goes off with it; in the Trash, "Show earlier" puts it on the Restore of the first item it brought, and in Changes on the first line it brought. Only the focus it held is handed on: a tap that gave it none, as in Safari, leaves the focus where it was, so no keyboard opens.
- **Edit and Add a Task open the Entry's page**, over the whole Journal column at every width, as a Task's page opens over Attention (section 8.3). It holds the words as typed in a field that grows with them, its Save in the page's header, and the Entry's Tasks under the words with a field that adds one. Its heading, in the header, names the page by when its Entry was made: the day as a Task's mark gives it (section 8.3), with the year only for another year, then the time, "28 Nov, 4:00 PM", whole on the narrowest phone. Nothing on the page runs past its column at any width, and a key typed in long words leaves the page where it is. Edit puts the caret at the end of the words; Add a Task puts it in that field.
  - The words are saved by Save, or by Ctrl or Cmd and Enter, against the Version the page opened on: a change made meanwhile is never overwritten, and the words stay on the page for the person to keep or discard. Words typed while a save is on its way stay on the page, still to save. Once a save is refused for a change made meanwhile, Save is off. A line marked as an Inline Task that the words gain makes a Task when they are saved; one they lose deletes none.
  - A Task added there is added at once, with `add_task`, and the words are left as they are. Enter adds it and leaves the field ready for the next.
  - Back, or Escape, returns to the Journal, with the focus on the action that opened the page; its Entry's row gone, as its Entry went elsewhere, on the Entry now in its place, else the one before it, else the composer. Words changed and not saved are not dropped silently, nor is a Task typed and not added: the page asks first, about either or both. It offers to keep editing or to discard them, and Save, which closes the page once the words are saved, asks so about a Task typed and not added.
  - **Its Entry changed or gone elsewhere**, in another tab, on another Device or by the Agent, the page is the Journal's, not its Entry's row's, so the row going never takes it or its words. With no change made on it, the page takes the newer words and Version as they arrive. With a change made, it says at once that the Entry was changed elsewhere and that Save would be refused, and Save is off; the words stay, never saved over the newer Version. Its Entry deleted or moved, the page stays with the words, Save off, the focus where it was, and says what happened: "Sent to the Trash elsewhere. Your words are kept here." with Restore, which brings the Entry back and turns Save on again, against the restored Version; or "Moved to another Context elsewhere. Your words are kept here."
  - An Unsent Entry is still edited where it is shown, since it has no Tasks yet and is saved on the Device (section 8.8).
- **The aimed composer.** Aimed at a Project from its page (section 8.3), the Journal's composer says "Next Task for <Project>" above its field, with "Not for this Project" to remove it, and puts nothing in the words: no `#` Reference is added. The aim lasts one Entry: sending it, removing it or switching Context ends it. An aimed Entry kept Unsent says that the Tasks it makes once sent are not put in the Project, since nothing then puts them there.
- Search sits in the Journal column (section 9.4). Wider than a phone its field is a pill in the Journal's header, beside its title; on a phone it waits behind a button there (below). While it holds words, or any chip is set, the time chip too, what is found shows in their place, and follows each change as the Journal does. An Entry or a Task found opens in the Journal. A Project found, a Finished or Dropped one too, sets the Project chip to it and clears the words, so it leads to everything in it; a Person found sets the Person chip to them and clears the words, so they lead to everything about them. Escape ends the search, its words and its chips both; opening a hit suspends it. An Entry or a Task found opened, the Journal shows it as before, and the search is kept: its words, its chips, its hits as last read, and where its list was scrolled. It comes back as it was by Back, by a press on its field on a desktop, or by the search button in the Journal's header on a phone, its list read again so a change made meanwhile shows, and the focus goes to the hit that was opened, or, if that hit is no longer found, to the list's status; its field reached by the keyboard, by `/` or Tab, brings it back with the caret kept there. Suspended, its field holds its words with no clear button and no Esc key cap, its chips are folded, Escape in the Journal does what it does there, and whatever else ends a search, opening an Entry from elsewhere on the screen or a switch of Context, ends a suspended one too. Opening a hit is one entry in the browser's history at the main screen's address, as a page over Attention is (section 8.3), so Back from the Journal returns to the search once, and a second Back goes where it went before; the search back any other way, or ended, takes the browser back over its entry. Once back, while the search asks something, Escape ends it wherever the focus is, from the page too after a press on words that take no focus, such as the count, unless a field outside the search, such as a composer, or an open menu has it, or a composer's box or the search's own, where Escape does nothing (section 8.2), and where there is hover the field then shows an Esc key cap, its name saying Escape ends it; the field's clear button, shown while it holds words and not while it holds spaces alone, clears the words alone, keeps the chips and reads the list again. On a desktop `/` puts the cursor in the field, unless it is typed in a composer or another field, where it stays a `/`. The field empty and focused says it searches the Entries, Tasks, Projects and Persons of the Context, named, by their words and by what they mean. "Nothing found for “…”" names the words, in two lines at most, cut with an ellipsis, while the field holds them all and a screen reader hears them whole, and for each chip set says what it keeps out and offers to lift it, "Search any time" for the time, "Search every Project" for a Project, "Search every Person" for a Person and "Search every Author" for an Author, each lifting its chip and reading the list again, as a quiet button drawn beside what it lifts. The count and Nothing found are a live status, Nothing found's offers following it outside it. The words are asked once typing pauses, for 150ms; setting or lifting a chip, the clear button and Escape act at once. With no answer 300ms after a search is asked, the status says "Searching…", and while a newer search is out, what is shown for the one before is dimmed and busy. A newer search that fails leaves it so, or dimmed alone once refused, its count not said for the newer words; failed for want of the network, it is asked again once the network is back, and its problem goes with the answer. Failed otherwise, Praxis answering with an error, its red line says "The search could not be done." with Try again, which asks it again; its problem goes with the answer, or with the person's next change. Refused by the tool, as for a Project sent to the Trash elsewhere, it says why in the tool's words with no Try again, what is shown stays dimmed but not busy, and its problem goes as a failure's does. A change refused from a hit, as a Reopen from a Task found's round control, is said over what is found until the person's next change from a hit, accepted or kept Unsent, or a new search, its words or a chip changed; a read landing meanwhile, as a change made elsewhere brings, leaves it said, and so does a read that fails, said there in its place until a read is shown. Offline, the field is shown but cannot be used, and says "Search needs the network." (section 8.8); on a phone its button still opens it, to say so.
- What is found is grouped by kind, always in this order: Projects, Persons, Tasks, Entries. Each group sits under a heading drawn as Attention's sections are, with the kind's icon and how many were found, and a kind with nothing found has no heading. Within a group, hits keep the order the tool gave; the tool's one list is reordered for no other caller. What matched is marked on `match`. A hit's time reads as the Journal's days do, in the Context's time zone, the weekday shortened beside the time, "Today · 4:41 PM", "Yesterday · 8:30 PM", "Wed, Nov 18 · 7:55 PM", with a year only for another year, then its Author when it is not the person, named as elsewhere on the screen. A hit is named for a screen reader by its kind, its time and its excerpt, and a Project or a Person found by what a tap does too, as its line says it: a Person found says "Everything about them" in place of its time, and a Project found "Everything in it", first in its line, before its time, "Everything in it · Today · 4:41 PM". One "Show more found" ends the list, and what it brings joins its kind's group, so no group is cut short.
- **Close in meaning.** Where words were given and meaning was asked, an Entry found in which nothing matched was found only by meaning, and goes after the Entries under a heading of its own, "Close in meaning", with a line saying these hold none of the words but are about something close. An Entry found both by the words and by meaning stays with the words. When anything found holds the words, the group is folded behind "Show N Entries", a quiet button with its chevron that unfolds it with one tap, and new words fold it again; when nothing holds them, it is open. A hairline parts it from the groups above it, and with none above it, none is drawn. When search answered from words alone, there is no such group, and the line saying why stays under the count; answered so because the month's spend reached the cap, the line leads to the cap in settings, as the cap's Notices do (section 5.7).
- A row of chips narrows what is found: the time, a Project, a Person and an Author. It shows under the Journal's header only while the search is in use: from the moment its field is entered, and for as long as the search asks something. Wider than a phone, a press or the focus going anywhere outside the search, with nothing asked, or Escape, folds it back to its field, the focus on the search's box where nothing was asked (below). A chip not set is a `surface` pill with a `rule` border and a chevron, and opens its picker. A chip set is `ink` with `surface` text, says what it holds on one line, cut with an ellipsis, with an x, and one tap lifts it and reads the list again. The time chip offers Any time, Today, Last 7 days, Last 30 days and a range of days, its two ends named fields, reckoned in the Context's time zone from today there, both ends included, and sent as the tool's `from` and `to`. With no words, the time chip lists everything made in its days, newest first, each hit's first words as its excerpt, under a count saying "Everything from today, newest first", "Everything from the last 7 days, newest first", "Everything from the last 30 days, newest first", or "Everything from" with the range as the chip says it, "Everything from Jun 1 – 30, newest first"; with words, it narrows what they find. The Project chip opens the composer's own `#` picker, reused rather than copied, with a field that narrows it, offering Projects alone, the Finished and Dropped ones too, each marked so, and never a new one; set, it says the Project's name, and the field offers to search within it. With no words, it lists everything in its Project, newest first, each hit's first words as its excerpt, under a count saying "Everything in <Project>, newest first"; with words, it narrows what they find. The Person chip opens the composer's own `@` picker, reused rather than copied, with a field that narrows it, each Person told apart from another of the same name as there, and never a new one; set, it says the Person's name. With no words, it lists every Entry that Mentions the Person and every Task ever Delegated to them, a finished one too, newest first, under a count saying "Everything about <Person>, newest first"; with words, it narrows what they find. The Author chip offers you, the Agent, any Connection, and each Connection of the Context by its name, in the order they were made, an ended one too, marked so, since its name stays on what it made (section 7.2), read from the Deployment's list of Connections with the ended ones asked for; a name two Connections share is offered once. Set, it says "By <Author>" and is sent as the tool's `author`, any Connection as one with no name, and with no words it lists everything by its Author, newest first, under a count saying "Everything by <Author>, newest first". Chips set together narrow together, and such a count names each in the chips' order, the time first: "Everything from the last 7 days in <Project> about <Person> by <Author>, newest first". With words, the count names each chip set as it does with none, in the chips' order: "Found 2 from the last 30 days in <Project>". Each chip, its picker and the range's fields are reached by the keyboard and named; Escape puts a picker away. A chip set is named with the words it shows, so a voice saying them presses it: "Time: Last 7 days, remove", "Project: <Project>, remove", "Person: <Person>, remove" and "By <Author>, remove". A Project or a Person picker that holds nothing for what is typed says "No Project is named so." or "No Person is named so." as a status, heard once as it shows.
- A Task found keeps its round control, which finishes it, or reopens a finished one, as in Attention, and its title opens it in the Journal. The control is drawn as the Task row's, and finishing or reopening it is said once, out of sight, in Attention's words: "Finished “…”.", with the next Due Date for a Recurring one and the day it will be Deferred until, as there, or "Reopened “…”." Its line says where it stands with Attention's marks after its time and Author: Finished, Dropped, its Due Date and Overdue, Recurring, Waiting, Delegated and Deferred. A finished one is muted and struck through. A Project found says, after its time, that it is Open, Finished or Dropped, and while open its count of actionable Tasks, its Due Date and Overdue, and Attention's flag when it has no open Task. While the flag shows, the count is left out, since the flag says none is actionable: "Open · Needs a next Task or finishing", never "0 actionable" beside it.
- **The hits are one Tab stop**, every group's together, after the field and the chips in Tab order: the hit focused last, and the first once the hits are found for something newly asked. Up and Down move along them in their order on the screen, across groups, Close in meaning's fold among them where it shows and a folded group's hits passed over; Home and End go to the first and the last, and nothing wraps; Left and Right move between a Task found's Finish or Reopen and its link. Down from the field reaches the first hit, past the chips, and Up from the first hit goes back to the field, the caret where it was (section 8.11).
- **Keys on a Task found.** With the focus on its Finish or Reopen or on its link, `x` does what that button does, and Enter on the button shows the Task's place in the Journal, as its link does. Other hits take no letter (section 8.11).
- **Escape leaves an idle search.** Wider than a phone, Escape in the search's field, or on a chip with its picker shut, that finds nothing asked, the field empty or holding spaces alone and no chip set, moves the focus to the search's box, the spaces dropped and the chips folded. So from a search that asks something, a first Escape ends it with the caret kept in the field, and a second leaves the field. The box is focused by the screen alone, with no Tab stop of its own, and shows the focus ring as any focused control does. The box is no field, so the main screen's keys work from it (section 8.11), and `/` gives the field the caret back. Tab from the box goes back into the field, Shift and Tab to what comes before the search, and a second Escape there does nothing: it closes no Task's or Project's page. With a picker open, Escape shuts only the picker, and the next Escape leaves for the box. The field's name says Escape among its keys wider than a phone, though no key cap shows it while nothing is asked. On a phone Escape, from a hardware keyboard, ends the search as before, the focus on the button that opens it.
- **On a phone, search is a screen of its own** in the Journal tab, opened by the search button beside the Journal's title, which gives its field the caret: a back arrow beside the field, the chips in one row that scrolls sideways, each edge a chip lies past fading, and back at its start once a chip is set or lifted, what is found, and the tab bar, with no top bar, no Journal title and no composer; the Journal's title stays in the outline for a screen reader, above the groups' headings, with nothing drawn. The back arrow ends the search, its words and its chips, and returns to the Journal where it was scrolled. Lifting a chip there, by its x or by Nothing found's offer, keeps the search on its own screen, even with no words left and no other chip set. Every chip, a Task's tick, every hit and the range's From and To fields is at least 44px tall. On a desktop the search stays in the Journal column, the composer below what is found.
- A link to a trashed record shows as deleted. A Follow-up of a trashed Entry shows that it continues a deleted Entry.
- A Held Change shows as a marker on its Entry that leads to Attention.

**How an Entry's words are shown.** ADR 0025.

- An Entry's words are rendered as Markdown, on the screen only. An Unsent Entry is rendered like any other.
- **The set** is fixed, with CommonMark's syntax: emphasis and strong, inline code and code blocks, links and bare addresses, bulleted and numbered lists, quotes, headings, tables and images. A line typed within a paragraph stays a line. A table's body cells wrap between words, and its header cells and its figures (a number, an amount or a date) keep to one line, so a phone shows a few columns whole. A table still wider than its column scrolls sideways inside the Entry, as a code block, which never wraps, does, and where either is cut, while more lies beyond, that edge is drawn in `edge`.
- **Shown as typed**: raw HTML, footnotes, strikethrough, rules and task-list checkboxes. An Inline Task's line shows as typed, with no checkbox. Its Task is shown with the Entry.
- **Addresses**: a link or an image takes only an `https` address. Anything else is shown as typed. A bare address is one typed with its `https://`: `www.` and a mail address are words. A link opens in a new tab and sends no referrer.
- **An image** is given by its address, and Praxis keeps none of its bytes. It sends no referrer.
  - It loads by itself only in an Entry whose Author is the person and which did not come through the Conversation.
  - In any other Entry it shows its description and waits for a tap, and so it does in one whose words the Agent last changed, through a Held Change the person tapped (section 5.3). A tap loads that image for that showing and is not remembered. Editing the Entry makes it the person's, and its images then load by themselves.
  - One that fails to load shows its description and its address as a link.
  - The content security policy, which the Worker puts on the screen and its files, allows images from any `https` host, and nothing else from anywhere but the Deployment's own address.
- **How it looks** is fixed in the [Praxis design system](https://claude.ai/artifact/1drME2ytFn9ta9seAetLuw): the Rendered Markdown section of its `project/README.md`, drawn in `project/components/Markdown/preview.html`, from [Styles for rendered Markdown in the design system](https://github.com/nuntz/praxis/issues/36).
  - Markdown changes weight, indentation and face, and never takes the Context's accent. A heading, a list and a quote keep the words' size; only code and a table are set smaller, so a line of code or a row fits the column. Its one colour is the muted one, for a quote, the third heading level, a list's markers and a table's header. A heading is the size of the words around it, and three levels are kept apart: bold, semibold, and semibold in the muted colour. Its element is counted within the Entry, under the day's heading: the shallowest level the Entry uses is the fourth, the next the fifth and the rest the sixth, so the page's outline never skips a level, and the look stays its Markdown level's.
  - A quote is indented behind a hairline, in the muted colour. Code is in the Device's own monospace on the inset colour. A table is hairlines only, with no box and a muted header.
  - The three kinds of link are told apart by shape. A Mention is a tinted pill, a Reference is an inset pill, and a link or a bare address is underlined ink.
  - An image that has loaded has no frame. One waiting for a tap is one line: an icon, its description and "Show image". One that failed is the same line saying it did not load, with its address.
- **Never rendered**: both composers and an Entry's page, which show the words as typed with no toolbar and no preview; the words a Version or a Held Change compares; a search result's excerpt; a Task's title; a Project's or a Person's name.

### 8.5 The Conversation

- Every Message, scrollable to the start, opening at the newest (section 8.1). The newest page read again, as the live channel rejoins, on a Clear, or on a change to a Task while a Brief or a Review is shown, keeps each Message shown that is still there as it was: the focus stays in it and an open fold stays open. One that holds none of the Messages shown, as after more than a page was said elsewhere while the live channel was down, replaces them as a Conversation cleared is read afresh, at its newest, and "Show earlier Messages" brings them back in order, never below newer ones. Jump to latest hands the focus to the composer, with no scroll, and says how many arrived, "1 new Message.", as in the Journal (section 8.4). Each "Show earlier Messages" puts the focus on the newest of the Messages it brought, scrolled only as far as its ring needs to be drawn whole, or not at all when it is taller than the room its column shows it in, as "Show earlier Entries" does (section 8.4).
- The Conversation's header holds its title and the Call button alone: its composer names the Agent and the Context.
- **The Call button** sits in the Conversation's header: a phone icon and "Call", on a phone too, a neutral pill that leaves the accent to the Conversation's Send. It is there wherever a Call can be offered (section 6). Offline, or at the cap, it is shown but cannot be pressed, and says why. While a Call is being set up it says "Starting…", and is named so: busy, at full strength, never drawn as one that cannot start, and a press does nothing. In a Call the header says so, with the time so far and what holds: "Muted" while the microphone is off, "Agent working" from a handover until its answer, while any handover waits for one, and otherwise that what is said is kept as Messages. The composer gives way to Mute and End, End in `warn`. Mute keeps its name, and its icon shows the microphone on or off. A start that gave the Call button the focus, from the keyboard or by a click or a tap, gives it to Mute as the button goes, as section 8.4 hands focus on, and a tap that gave it none, as in Safari, leaves it where it was; the Call's end gives the focus back to the Call button.
- A Message from the Agent, a Brief and a Review included, is rendered as an Entry's words are (section 8.4), except that an image never loads and shows as its description. The person's own Messages show as typed.
- A Run's calls fold under the Message it left, each change linking to its record, with the Run's cost on opening it. The fold is named by the tools used ("1 tool used", "No tools used"), never as calls, since a Call is spoken, and so is the list inside it, "Tools used". Each tool is said in words, "Recorded an Entry", "Finished a Task", its raw name kept in the Run's transcript; a call that did not succeed says why after it, "Searched · not found"; and calls of one tool in a row are one line with their count, "Edited an Entry · 15 times · 1 not found", their changes listed under it. A change reads as what happened to the record, "Recorded:", "Changed:", "Deleted:", then the record's summary. An Entry or a Task links to it in the Journal, a changed Entry opening the Entry whose Edited mark leads to its Versions; a Project to its page in Attention; a Person, who has no place of their own, to the search narrowed to them; and a record sent to the Trash to its item there, its Restore taking the focus. The fold has no Restore of its own: one way back, by ordinary means (ADR 0005). A record that has left the Trash since, restored or removed for good, says so where its link was followed, ", no longer in the Trash", as an Entry's link to a record in the Trash says it is deleted; one removed for good by the Run itself has no link.
- From a Message sent until the first words of its answer, "Agent working" stands where the answer will appear. Messages sent in quick succession wait for their Runs one after another (section 5.2), so it stands while any of them has neither an answer nor a Notice, under the first still waiting. Once a tool call of the Run answering that Message has ended, it says how many the Run has made so far, each call counted, "Agent working · 1 tool use so far", "Agent working · 2 tool uses so far", so a long Run is told from a stuck one; it says tool uses, since its fold counts the tools themselves, so a Run that searched twice says "2 tool uses so far" and then "1 tool used"; the Call bar's "Agent working" says the same. The count is drawn, never read out as it changes: "Agent working" is said once, as the Message is sent (section 8.11).
- An answer shows under the person's Message it answers, after any answer already there for it, never under the newest because it is newest: arriving live, it takes the place a reload shows it in. A Brief or a Review, which answers no Message, comes after the others.
- An answer being written grows where it will stand: the blocks drawn stay as drawn, a table scrolled sideways where it was, and only the last is drawn again as words arrive.
- A Held Change waits where the Agent left it, as well as at the top of Attention and on its Entry. It is counted in the Attention badge.
- A Brief says when it was taken, and says so once Tasks it names have been finished since. The live Attention list stays beside it.
- On a phone the Agent tab carries a badge while a Brief or Review is unread, and the Call's mark while a Call goes on: the phone in the accent at the icon's other shoulder, so it is never taken for the unread dot, named in words: "Agent, on a Call".
- Notices that are not Messages: a failed Run with a way to try again, the cap, no key, no network. A failed Run's Notice sits under the person's Message, outside it, with Try again before the way to save the Run's transcript. Try again takes its Notice away and gives the focus it held to the composer. A Notice that takes the composer's place, no network, the cap, no key, or a Conversation that cannot be opened, takes the focus the composer held, and the composer takes it back when it returns, while the focus has not moved on meanwhile.

### 8.6 Settings

Settings is a screen of its own, at `/settings`, each section at `/settings/<section>`. It takes the main screen's place, and Done, the browser's Back or Escape returns to the main screen as it was left: its tab, where each column was scrolled, the drafts in its composers, and a page open over Attention. Escape with the focus on the Keep it or the Keep them of an act that waits is the exception: it takes the mark off, and Settings stays (below). So is Escape with the focus in a form opened in a section, as New Connection, Delete… or the question about Unsent writes: it closes the form, as its Cancel or Keep it does. Those pages have entries in the browser's history at the main screen's address, `/`, and no address of their own; going back through history closes the top one (section 8.3), and a page closed while Settings is shown, as by a switch of Context, is gone back over as Settings is left. A search suspended by opening a hit has an entry there too, which Back returns to the search from (section 8.4). Its top bar is the main screen's, with Done in the gear's place and no Attention button, so the mark (and the wordmark from 720px up) and the Context switcher stay where the main screen has them, at every width. A Call goes on while Settings is shown, and its top bar says "On a Call", which leads back to the Conversation. A Release ready shows in its top bar too (section 8.8), as on the main screen. Its reload lands on the section the address names, with the main screen kept underneath as it was left: its tab, its pages open, where its columns were scrolled and its search (section 8.8). A sign-in that lapsed and is made again lands on `/`, even where Access returns the browser to an address of Settings (section 8.8).

Its sections are in two groups, the current Context's and the Deployment's:

| Group | Section | Holds |
|---|---|---|
| The current Context | **General** | The time zone, chosen from the list of zones, and both zones when the Device's differs, with one tap to switch to the Device's (section 3.1). |
| | **Brief and Review** | The Brief's time, the Review's day and time, each with its switch, and the Notification switch. While the Brief or the Review is off, its time, and the Review's day, are shown and cannot be changed. |
| | **Standing Entries** | The full list for the Context. Each Unmark is described by its Entry. An Entry unmarked is said where it stood, as "“Repaint the hallway…” is no longer standing.", with Mark standing again, which takes the focus and goes at the person's next act. |
| | **Changes** | The Context's list of changes, newest first, filtered by caller, with a Connection's reads listed alongside: each change's caller, time and Effects, each read's Connection, time, what it did and how many records came back or what it was answered. It says what happened in the glossary's words, reading each Effect with the tool of its change: a record deleted by a delete was "sent to the Trash", one deleted from the Trash "removed for good: its words are gone", one made by a restore "restored from the Trash", an Entry changed by `restore_entry_version` has its "words restored to a Version"; what else the call itself changed is said by its tool, an Entry "edited", "link added", "link removed", "marked Standing" or "no longer Standing", a Task "finished", "dropped", "reopened", "renamed", "dates set", "Recurrence set", "Recurrence removed", "delegated", "taken back", "set Waiting", "no longer Waiting" or "moved", a Project "finished", "dropped", "reopened", "renamed" or "Due Date set", a Person "renamed", the Context "time zone set", "Brief's time set", "Review's time set" or "Notifications switched", and anything else a call changed, an Entry changed by the tap on a Held Change among it, stays "changed", as what a rule did stays "changed by a rule"; under `move_record` a record that left was "moved to another Context" and one that arrived "moved here from another Context", with "by a rule" for those that went with it, while a unit that came back because its Context was deleted was "made by a rule"; a Held Change is "left", "made by your tap", "cancelled" or "lapsed", and the person's tap on one is "You, for the Agent", since the change is the Agent's (section 4.7). A rule's Effects of one kind and what, one after another, fold into one line, "and 30 Tasks sent to the Trash by a rule", which opens in place to list each by its summary, or stays a line when none has one, as what was removed for good; so each item emptied from the Trash keeps what went with it, and each the call made is a line of its own. A read is said in words, "Searched: 3 records", and an answer other than `ok` in a sentence, "the request was malformed". It reaches back by hand, never further than both lists have been read, and a change made while it is shown comes over the live channel. A Connection's reads are as of the last read, since the live channel carries none. There is no activity screen beyond this. |
| | **Trash** | Each item, newest delete first, with Show earlier while there are more: what was deleted, its Restore, what went with it, two or more folded into one line, "With it: 2 Entries and 30 Tasks", which opens in place to list each, and "Deleted 28 Nov · Stays until 28 Dec 2026", with Remove for good apart from Restore, under the row's words on a phone and at its end on a desktop. Restore is quiet, as the Journal's is. Remove for good and Empty the Trash wait until the Trash is left (section 3.8). A restore is said where its item stood, as "“Repaint the hallway…” and 2 Tasks are back in the Journal.", which takes the focus and goes at the person's next act; marking one moves the focus to its Keep it, emptying to Keep them. A press while a restore is out does nothing, and no control is disabled, so the focus stays where it was; a refusal is said, with the focus on what was pressed. Each Restore and Remove for good is described by its record's line. |
| | **Conversation and search** | Clear the Conversation, quiet, and rebuild the search index. Clear waits until the section is left (below). |
| Everything in Praxis | **Contexts** | Each with its accent colour, the current one said so. Retire is offered only while another Context is not retired or marked to retire, and waits until the section is left (below). |
| | **Connections** | Each with its Context, its whole address with a Copy, and whether it is limited to reading. End waits until the section is left (below). |
| | **Devices** | Section 8.10. |
| | **Spend** | The spend cap, its field holding the cap it has, and the month's spend against it. A cap is typed with or without its dollar sign and its thousands' commas, and a comma before its last one or two digits is read as a point. |
| | **Backups and Export** | When the last Backup was made, and making an Export. While no Backup has been made for three days, it opens by saying since when, and that an Export keeps a copy now. An Export made is said, with its file's name, and the last Backup's row says that one restores only into a Deployment that holds nothing yet. |

- Wider than a phone the sections are listed beside the one shown, and Settings opens on General. On a phone the list is a screen of its own, and each section opens from it; each row says what its section holds now, a count only above zero.
- Opening a section, from the list of sections beside it or from the phone's list, puts the focus on its heading. Settings opened from the gear puts it on the heading of what it shows: General's wider than a phone, the list of sections' title, "Settings", on a phone. On a phone, going back to the list, by its Settings link or the browser's Back, puts the focus on the row of the section that was left, as Back returns the focus to what opened a page for Attention's pages and an Entry's page.
- Each section opens with one note of a sentence or two saying what it is for. A change that is refused or cannot reach Praxis is said once, under the group it came from; a read that fails is said in place of what it could not read. A name or a cap refused stays in its field as typed.
- A Context, a Connection or a Device is a row of its list: its name as the title, its details as the note, the one act it is for shown (a Connection's Reading only switch, a Device's Remove), and the rest behind More. Rename turns the title into the name's field in place. A Device removed is said in its row's place, which takes the focus, until the person's next act. New Context and New Connection open their form on demand, under their list; it closes once made or cancelled. New Connection starts on the current Context, and says that its Context cannot be changed later.
- **An act that cannot be put back waits until its section is left** (ADR 0028), as Remove for good waits until the Trash is left (ADR 0027): End a Connection, Retire a Context and Clear the Conversation only mark what they would do, and send it when the section closes, by another section opened, the phone's list of sections opened, Settings closed, the Context switched or the Release button's reload (section 8.8), never when the app is hidden or killed. The marked row says what will happen and when, "Ends when you leave Connections. Its address stops working.", "Retires when you leave Contexts. Its 2 Connections end." ("Nothing else ends." with none), "Cleared when you leave Conversation and search.", beside a Keep it that takes the mark off; marking puts the focus on Keep it, and Keep it puts it back on what marked it; Escape with the focus on it does the same, and goes no further. Until then nothing has happened: the Connection works, the Context is current where it was. A mark that cannot be sent does nothing, and the screen's notice says so, as "Praxis could not be reached: nothing was ended."; one the reload could not send is said so too, and the screen stays to say it, the button as it was; with no network the reload's box names the marks first, as a reload would lose them; any other refusal is said there in its own words, as a Clear refused because a Message came after the newest one shown: "A Message came after the newest one you had seen, so nothing was cleared: look at it, then clear again." Delete a Context keeps its typed name (section 10.4), and Remove a Device stays one tap, since it can be switched on again.
- A section shows at most one solid button.
- A switch is a switch, not a checkbox.
- A standing Notice shows in Attention only, and leads to the section that deals with it, where there is one: the cap to Spend, no good Backup to Backups and Export.
- **The first Context**: a Deployment with no Context shows only the form that makes one, with `create_context`, the tool the setup wizard uses too.

### 8.7 Notifications

ADR 0013. Glossary: Notification.

- Sent by Web Push when the Agent leaves a Brief or a Review. Nothing else in Praxis ever sends one.
- Fixed wording naming the kind and the Context: "Work: your Brief is ready", or "Work: your Review is ready". Nothing from the Message or the Journal, not even a count.
- Off until the person switches them on for a Device, from a tap. Each Context has one switch covering both kinds, on for a new Context, so a Device switched on hears from every Context until one is switched off. No quiet hours, no switch per kind.
- The Context's object asks the Deployment object to notify, telling it the kind only. The Deployment object words it from the Context's name and sends it to each Device switched on.
- Nothing to raise sends nothing, for either kind. A late run notifies when it finally happens.
- A new Brief's Notification replaces the earlier one for that Context on a Device, and the same for a Review: one tag per kind and Context where it is shown, and one topic per kind and Context at the push service while it waits there undelivered, for a day at most. Two Contexts give two Notifications.
- Every switched-on Device receives it, including one with Praxis open.
- It cannot be withdrawn, so one may linger after the Brief was read elsewhere. Tapping it opens that Context's Conversation.
- The Worker holds a signing key pair. A Device whose subscription the push service reports gone is switched off.
- On iOS a Notification reaches only a Praxis added to the Home Screen.
- There is no email, and no badge on the installed app's icon.

### 8.8 Offline

ADR 0020. Glossary: Unsent, Offline Copy.

Capture never fails, and Praxis is not local-first. The server stays the only place a rule runs or a Task's state is derived.

**Opening with no network.**

- The service worker keeps the built screen: the files the Worker serves at the Deployment's own address, and nothing else: never anything under `/api/`, and no image but the screen's own icons, never one an Entry shows. It asks the network first and shows what it kept only when the network cannot be reached, so whatever the network answers is shown: a lapsed Access sign-in sends the browser to Access's login page, and nothing kept is shown in its place. Access sends the browser back to the address it was at once the sign-in is made again, and the service worker answers an address of Settings reached that way with the main screen, at `/` (section 8.6).
- The browser keeps the Contexts it last read: each one's id, name, accent and whether it is retired, and nothing of its Journal. With no network Praxis opens on the Context the Device last showed, from that list, and reads it again once the network is back. The Journal's composer names that Context in its accent, and its times are in the Device's time zone until the Context's settings are read, or in the Context's own where the Offline Copy holds it. A Device that has read no list opens on none, and says it needs the network.
- Each release keeps its own screen, and replaces the last once the browser has its service worker, which it fetches with the network. Until then the Device opens the earlier screen with no network, and the first load with the network is the current one. Unsent writes are kept in the browser's storage, apart from the screen: an earlier screen still open sends its own to the current Worker once the network is back, and the current screen sends whatever is left. So a release reads the Unsent writes an earlier one stored, as stored, and keeps any it cannot read, such as one a later release's screen open beside it stored, and the tools take what an earlier screen sends.

**A Release ready.**

- A Release is ready when the screen, opened under a service worker, is claimed by another: the service worker of a new Release claims the screens open as soon as it has kept the whole of that Release's screen, and its name is made from the screen's files, so a deploy that changes only the Worker makes no new service worker and shows nothing. A screen opens under the service worker controlling it, or, opened by a hard reload past it, under the one already active. The first service worker's claim of a screen none was active for is never a Release, and nor is the claim of the one active as it opened.
- One release watch serves the whole screen. It asks the browser for a newer service worker on opening, on coming into view and every 15 minutes in view, at most once a minute and never while hidden, and asks no more once a Release is ready.
- The top bar then shows "New Release · Reload" (sections 8.1 and 8.6). It cannot be dismissed and stays until the reload, and a second Release while it shows changes nothing. Praxis never reloads on its own.
- **What a reload would lose.** A reload cannot carry what only the screen holds, unsaved and unsendable. One register of the screen holds it: each holder joins it while it holds some and leaves when it does not, giving its line's words, and the box under the button reads it live and never names a holder itself. Its holders: the Journal's composer's draft ("Your words in the Journal's composer"); the Conversation's draft, the one it holds while its composer gives way to a Notice too ("Your words to the Agent"); an Entry's page with unsaved words ("Your changes to an Entry's words, not saved"), and with a Task typed in its field and not added ("Your new Task for an Entry, not added"); an Unsent Entry's editor with unsaved words ("Your changes to an Unsent Entry, not saved"); a field in Settings typed into and not saved, a name, a new record's name or the cap ("What you typed in Settings, not saved"), one line however many; marks in Settings with no network, which cannot then be sent, one line naming them ("What you marked in Settings, not sent with no network: a Connection to end"), the Trash's too ("the Trash to empty and 2 items to remove for good"); a Call going ("Reloading ends the Call."); and the screen itself with no network and no Offline Copy ("With no network and no Offline Copy, the Journal and Attention go until the network is back."), since the new screen opens with neither, a line of what goes for a while rather than what is lost, said after the rest. A Task's or a Project's title is none: it is saved as its field loses the focus, so pressing the button saves it.
- **The button asks first** while the register holds anything, in a box under it: an alert dialog named by its first line, "A reload would lose what only this screen holds:", each thing on a line of its own, a Call's line going on "Reload once the Call is over, or end it now." With no network and no Offline Copy, the box says after them, apart, that the Journal and Attention go until the network is back, and asks with that line alone when nothing else is at stake. Its actions are "Not yet" and "Lose them and reload", or "End and reload" with a Call among its lines, which ends the Call, then reloads. The focus starts on "Not yet". Escape, a press outside or the focus leaving the box closes it and returns the focus to the button, which says with `aria-expanded` whether its box is open; a press that gives something else the focus leaves it there. A line goes as its thing is saved, sent or ended, and the box closes once nothing is left at stake. A Release arriving while it is open changes nothing in it.
- With nothing at stake a tap reloads at once into the new screen, as the box's reload does, the button reading "Reloading…", at full strength and busy; still on the page after a few seconds, it reads "Reloading, waiting on the network…". **The reload is a leave the screen controls** (ADR 0027, ADR 0028): the marks of the section of Settings shown, a Connection to end, a Context to retire, a clearing or the Trash's removals for good, are sent first, as closing that section sends them, and every write already on its way, such as a Task's title saved as its field lost the focus to the button, is let finish. What could not be sent is said as leaving says it (section 8.6), and the screen stays to say it, the button as it was, the marks spent as leaving spends them; with no network the marks are not sent, since the box named them and the person chose to lose them. A mark that finds the sign-in lapsed lets the reload go on, the mark spent: the reload goes to Access's login page, and back to the place once signed in again. A fault on the way, such as an answer no tool gave, is said, and the screen stays, the button as it was. Unsent writes are not waited for, nor their sends on their way: they are kept apart from the screen, and the new one sends them. A Run going on carries on, and shows once the new screen reads the Conversation. With no network the reload opens the screen the new Release's service worker kept.
- The reload lands where the person was. Before it, the screen keeps its place: the Context shown, the tab, whether Attention is open in between, the Task's and Project's pages open over Attention and the Entry's page open over the Journal, where the Journal and the Conversation are scrolled, by the item at each one's top, and the search asked, its words and its chips. The section of Settings is in the address already (section 8.6). The place is kept for this tab alone, in the browser's storage for the tab, and read once by the next load, which forgets it: a later reload by other means, a fresh open, or another tab opens as Praxis always does. A reload that goes to Access's login page for a lapsed sign-in comes back to it once signed in again. The place is the Context's: where the new screen opens on another, the Context retired or gone meanwhile, it opens as Praxis always does, and the entries the pages had in the browser's history are gone back over.
- Each part of the place comes back as it would by hand: a page over Attention keeps its entry in the browser's history, so Back closes it and never steps through an entry for a page not open; each page's record is read first, and one deleted meanwhile is skipped and says nothing, its entry gone back over. A read with no network opens the page on its record as the Offline Copy, or the Journal shown, holds it; one that fails any other way skips the page. A column is scrolled once its item is shown, reading earlier pages for it no further than were shown before; an item gone leaves the column at its newest. A search comes back entered, its words and chips asked again, a suspended one too. A place the new screen cannot read is read as none.

**Reading: the Offline Copy.**

- Switched on per Device, off until then, with `set_device_offline_copy`. Praxis holds only the switch; the Device holds the copy.
- Holds, for every Context that is not retired: the result of `view_attention`, every open Task and Project, every Person, the Standing Entries, the last 30 days of Entries, and any older Entry that Device has opened from search. It holds each Context's time zone too, so today and the Entries' times are that Context's.
- Fetched while Praxis is open: on opening, when the network is back, on coming into view and every ten minutes, at most once a minute. First it reads whether its switch is still on. Each Context's part is kept as it arrives, the one last shown first, and a Context switched to that the copy does not hold yet is fetched at once.
- Shown, when the network cannot be reached, as last fetched, with the time that Context's part was. The person can switch Context.
- Search, older Entries, the weeks ahead, the Trash, Versions and the change log need the network, and say so.
- It holds no image an Entry shows, and the service worker keeps none. Without the network an image shows its description.
- Its text sits in the browser's storage unencrypted. Turning it off or removing the Device clears it, on that Device's next contact if it is away, and the person is asked first about any Unsent writes: kept, to be sent, or discarded with the copy. Turned off here, nothing is switched off until they answer; switched off elsewhere, the copy is cleared whichever they choose. The question takes the focus, and Cancel, or Escape in it, puts it back on what asked.
- A copy a later release cannot read is read as none and fetched again on the next contact, since the server holds all it holds.

**Writing: two Unsent writes.**

- On every Device, with or without an Offline Copy: recording an Entry and finishing a Task.
- An Unsent Entry may be a Follow-up to an Entry the Device holds, carries its Inline Tasks, and links only to records the Device holds. It makes no new Person or Project: with no network the composer's pickers offer only what the copy holds. With no Offline Copy it is words and Inline Tasks only. What it leaves off, it says.
- It sits in the Journal where it will go, marked Unsent, its Inline Tasks shown as part of its words. A Task finished Unsent is marked so and leaves Attention. Nothing that would follow is shown. A count of Unsent writes is visible whenever there is one.
- It is the person's to change: an Entry can be edited or discarded and a finish undone, with no trace. Nothing can point at an Unsent record.
- It carries its made-at time and a key. A write made while the Device has the network and nothing Unsent waits ahead of it is sent at once with its key and no made-at, so the Device's clock is never set against the server's; only one that waited, or whose answer was lost, is sent with its made-at.
- Sent only while Praxis is open, in the order made. The Device then catches up from the change log. If the Access sign-in has lapsed, it waits until the person signs in again.
- It never expires and lives on that one Device. Praxis asks the browser to keep its storage for good and says so beside the count where the browser will not promise it.

**On arrival** there is no merge logic. Finishing a Task already Finished succeeds with no Effects and runs no Recurrence again. Finishing one that is Dropped, deleted or moved is refused. An Entry linking to a record since deleted is recorded with that link dormant.

**A refused write** stays on the Device, marked as not accepted with the server's reason, at the top of Attention. A refused Entry can be edited and sent again, copied or discarded. A refused finish can only be dismissed. Nothing is dropped silently, and nothing is sent again by itself after a refusal. A network failure is not a refusal and is retried, a little later each time. An Unsent write whose key is older than 30 days is put to the person like a refused one. Sending a refused Entry again gives it a new key, since the server remembers the refusal under the old one, and it keeps its made-at time. An Unsent Entry edited after its answer was lost is put to the person the same way, with its edit, since its key gives back the Entry Praxis made with the words it had then.

**Everything else** needs the network and says so: every other Context write, tapping a Held Change, every Deployment tool, and the whole Conversation, an unread Brief or Review included. No Conversation text is ever stored on a Device, and a Message is never queued. The Conversation's draft, held while its composer gives way to the Notice that there is no network, is held in memory and not stored: it goes with the screen, and is never sent by itself.

### 8.9 Other ways in

From [Other ways in](https://github.com/nuntz/praxis/issues/28). Something reaches the Journal only through the PWA in the person's Access session or through a Connection.

- **Share sheet.** The installed PWA is a share target for text and links, never files. It works on Android and desktop Chromium. iOS Safari does not support it, so on an iPhone the person pastes.
- **Home-screen shortcut.** An app shortcut opens straight onto the Journal's composer.
- For both: nothing is recorded until the person sends it. The composer opens in the Context that Device last showed, which can be changed before sending. A shared link is text; Praxis fetches nothing. Shared text is added to a draft already in the composer and never replaces it.
- Both open the composer's own address, which the screen leaves for its usual one. Where the browser has a launch handler (Chromium), a share or the shortcut goes to the window of Praxis already open, so the draft there is added to; elsewhere it opens the screen afresh. The share is a GET of that address with the title, text and link as given, each on a line of its own, a link the text already holds given once.

### 8.10 Devices

Glossary: Device.

- A Device is one browser's installation of Praxis, known by an id Praxis keeps in that browser's storage.
- Praxis holds a record of a Device only while Notifications or an Offline Copy is switched on there. A browser with neither is not listed, and one whose last switch goes off leaves the list.
- It is named by itself from the browser and the system its user agent names, such as "Safari on iPhone". The person can rename it, and switching it on again keeps the name. The list shows when each was last seen: the screen names its Device in a header on each Deployment call, and a call from a Device listed is a sighting of it.
- Removing a Device, from any Device, switches both off. Its Offline Copy is cleared on its next contact (section 8.8).
- Removing a Device does not sign it out. The sign-in is Access's session, and settings says so.
- Unsent writes and the Context a browser last showed are kept in the browser and need no record.

### 8.11 Look, language and accessibility

- **A design system of Praxis's own**, new and not derived from mise's. Its tokens are in code as the source, and the SolidJS components are built from them. No third-party kit.
- **The direction is Atelier**: soft panels on a tinted ground, round controls and one type family, Figtree, with the Device's own monospace for code only. It was picked from three directions drawn on the canvas [Praxis design directions](https://claude.ai/artifact/2XWrtwoKZCBjJ6kcT3q5zS), in [Explore design directions for the main screen](https://github.com/nuntz/praxis/issues/34). Its tokens, voice and rules are captured in the [Praxis design system](https://claude.ai/artifact/1drME2ytFn9ta9seAetLuw), which the tokens in code are written from. Both are private to the person who made them.
- The canvas draws the main screen at desktop and phone width, in light and dark, in two Contexts, with these states: an Entry with an Inline Task and a Mention, a Held Change waiting, an unread Brief, an Unsent Entry and a standing Notice.
- A second canvas, [Praxis UI polish](https://claude.ai/artifact/2UgKxtc3ZoP6WhUMtdB9Cg), private like the first, draws what the first left out or got wrong, at desktop and phone width: the Journal and the Conversation opening at their newest with the "Jump to latest" pill, an Entry's actions, the Call button and a Call going, Settings with Brief and Review open, and the map of interface icons. Its directions marked as not picked were not. The other sections of Settings are built from the system.
- A third canvas, Praxis search directions, private like the others and linked from the design system's Search pattern, draws search in the row "Direction A, as decided"; the rows above it were not picked. With it the system gained one colour, `match` (light #FFE58A, dark #5C4A0E): the mark on what a search matched, in an excerpt or a title, with `ink` at 600 on it. Nothing else takes it, and the PWA's token test holds `ink` on `match` to 4.5:1 with the other pairings.
- **The app icon** is the Lucide hammer, kept from the predecessor, in white on a dark neutral tile. It never takes a Context's accent colour, since it stands for the whole Deployment. The same mark sits in the top bar beside the name, inverting with the theme. Interface icons are Lucide too, under the ISC licence. An icon sits beside its label, on the tabs, the sections of Settings, Attention's sections, the groups of what a search finds and the primary buttons; it stands alone only on a well-known action, such as Edit, Add a Task, Follow up, Dates, Send, Search, Close or More, and then has an accessible name and a tooltip. Lucide and the Figtree typeface, under the SIL Open Font Licence, are the only outside assets. Both ship with the app, which fetches nothing from elsewhere, and their licences ship beside it, with those of every library whose code is in the app, gathered from the bundle at build time.
- **Fixed**:
  - the layout of section 8.1;
  - light and dark, following the Device, with no switch;
  - one accent colour per Context, from a fixed set of six, Blue, Rust, Teal, Plum, Moss and Slate, shown in the top bar, the Context switcher and both composers, so the person sees where they are about to write. There is no theme beyond it;
  - the interface in English, with no translation layer. An Entry's words are kept exactly as typed, in any script, but the screen is laid out left to right and search by words finds words written with spaces between them: Chinese, Japanese and scripts written right to left are not supported (`.out-of-scope/other-scripts.md`). Dates and numbers follow the Device's locale, but for a Task's and a Project's marks, which give a day one way everywhere, "3 Dec", with the year only when it is not this year (section 8.3);
  - WCAG 2.2 AA, in light and in dark. Everything is reachable by keyboard. A focused control's outline is drawn whole: neither a column's edge, scrolled or not, nor a box it sits in, as a page's group of lines, nor the screen's edge cuts it. One criterion is set aside on purpose, for the four screen-wide keys alone: 2.1.4 asks that single-letter shortcuts can be turned off or remapped, and the main screen's `/`, `r`, `m` and `a` cannot. They serve one person, who chose them and does not use speech input, which is what that criterion guards against (#220). One more is set aside, for the Conversation's composer's field alone: 2.5.3 asks that a control's name hold its visible label, and that field, labelled "To the Agent in <Context>", is named "Message the Agent in <Context>" (section 8.2). It too serves speech input, which the person does not use (#220). The keys on a focused row (below) act only while their row or Entry has the focus, which 2.1.4 allows, so the set-aside stays at those four. Each address has a title naming its place, never a record or a Context: "Praxis" on the main screen, "Settings – Praxis" in Settings, and each section's name before that, as "Devices – Settings – Praxis".
- **The main screen's keys.** Outside a field, an open menu or list, as an Entry's More menu or the Context list, and the Release button's box (section 8.8), so from a composer's box or the search's box once Escape has left its field (sections 8.2 and 8.4), with no `Ctrl`, `Meta` or `Alt` held, and unless something on the screen took the key first:

  | Key | Desktop | In between | Phone, with a keyboard |
  |---|---|---|---|
  | `/` | Gives the search field the caret, unless there is no network, where search cannot be used. | As on a desktop, while Attention is shut. | Nothing. |
  | `r` | Gives the Journal's composer the caret. | The same, with Attention shut first. | Shows the Journal's tab, then gives its composer the caret. |
  | `m` | Gives the Conversation's composer the caret. | The same, with Attention shut first. | Shows the Agent tab, then gives its composer the caret. |
  | `a` | Focuses Attention's heading. | Opens Attention, as its button does. | Shows the Attention tab, then focuses its heading. |

  Each target declares its key with `aria-keyshortcuts`. At rest, a composer shows its key as a key cap at the end of its label, as the search field shows `/`, only where there is hover, so never on a phone; with words, or focused, it shows none. The Attention button in between names `a` in its tooltip. A letter is the same with Caps Lock on, and with Shift held is none of these. A key held gives its target once and its repeats are not typed there, until that key is let go, Shift pressed in the meantime or not, or the window loses the focus.
- **Lists the arrows move along.** An Entry's toolbar (section 8.4), Attention's rows (section 8.3) and the search's hits (section 8.4) are each one Tab stop, the control focused last in it, moved along by the arrows, Home and End, as their own keys, not the screen's. The Author chip's picker's choices are moved along by Up and Down, Home and End, as a menu's are (section 8.4). Down from the search field goes to its first hit, past the chips, and Up from that hit comes back to the field with the caret where it was. Up and Down on an Entry's actions step to the Entry before or after (section 8.4).
- **Keys on a focused row.** These act only while the focus is on the control named, which is never a field, so typed in a field or a composer each is typed:

  | Key | With the focus on | Does |
  |---|---|---|
  | `x` | An Attention Task row's round control or open button, in its sections or the weeks ahead, a Project page's too (section 8.3) | What its round control does. |
  | Enter | An Attention Task row's round control in its sections, a Project page's too | Opens its page, as its open button does. |
  | `x` | A Task found's Finish or Reopen, or its link (section 8.4) | What that button does. |
  | Enter | A Task found's Finish or Reopen | Shows its place in the Journal, as its link does. |
  | `e` | An Entry's toolbar or a touch screen's one button, not its open menu (section 8.4) | Edit. |
  | `f` | The same | Follow up. |
  | Delete, Backspace | The same | Delete, from its More menu. |

  A letter is the same with Caps Lock on, and none of these keys is itself with Shift, `Ctrl`, `Meta` or `Alt` held, as the main screen's letters are read. A key that acts is taken, and held it acts once, its repeats taken wherever they land until it is let go, as the main screen's keys are. Each control declares its key with `aria-keyshortcuts`: the round control and Finish or Reopen `x`, Edit `e`, Follow up `f`, and Delete `Delete Backspace`. There are no `j` and `k`.
- **Read out.** What the Conversation says goes through one region at the screen's level, there all along and outside the Conversation's column, so it is heard while the column is behind another tab on a phone or inert under Attention in between, and each thing is said once, never again as the newest page is read afresh. While the person is in an Entry's page, which leaves nothing under it in reach, nothing is said, and the last thing to say is said once they leave it. "Agent working" is said when a Message is sent. An answer to the person's own Message is read out once it is whole, never while it is written, and not in a Call, where it is spoken, with a pause between its blocks: a paragraph, a heading or an item that does not end in punctuation ends with ". ", a table's cell with ", " and its row with ". ". An answer of more than 40 words is read out as its first paragraph, cut at 40 words, then "… and more in the Conversation." A Brief or a Review is not read out: its badge and its Notification tell of it. A failed Run's Notice is said as it comes, outside a Call, where the voice says it; a problem the Conversation shows, a Message, a Try again or a read refused or unreachable, as it comes; a Call's start, "On a Call in" its Context, and each way it ends but the person's own tap or a switch; and the network gone or the cap reached as they take the composer's place, unless the focus is handed to their Notice, which then says it, or a Call's end said why. A record a Run's fold names that has left the Trash is said to have, as its link is followed.
- **A Release ready** is said once, politely, "A new Release of Praxis is ready", through a status in the top bar there from the start, and only while the top bar is shown: while a phone's search hides it, it is said once the search is left. The button's name is its visible words, "New Release · Reload", and that sentence is its description. Every word the screen shows of it says Release, never version, which is an Entry's.
- **Skip links.** The first Tab stops of the main screen are three links, hidden until focused and then shown at the top left on `surface` with the focus ring, over the whole top bar, their words wrapping where they would run past it, the link growing down, so no control in it is left half under the link, and on a phone, where the bar runs to the screen's edges, 4px inside it, so the ring shows on every side: "Skip to the Journal's composer", "Skip to the Conversation's composer" and "Skip to Attention". They lead where `r`, `m` and `a` do. In between, the third reads "Open Attention" and opens it. The Conversation's shows only while its composer does, which offline, at the spend cap and in a Call it does not.

## 9. Architecture

ADR 0006, 0010, 0017, 0023, 0024.

### 9.1 Shape

- One Worker and one PWA in one workspace. The Worker serves the PWA, the tool endpoint for the screen, and MCP under `/mcp`.
- A pure domain package with no Cloudflare or Bun imports holds the rules, the tool schemas and the parsers. Consequences are derived when read, never stored.
- Bun, Biome, Pulumi. Pi Durable is the agent runtime.

### 9.2 Storage

- All of a Deployment's data is in Durable Object SQLite. There is no D1.
- **Each Context is its own object**, holding its Journal, Tasks, Projects, Persons, Trash, change log, the record of its Connections' calls, Run records, words index and Conversation. The domain is in Praxis's own tables. The runtime's tables hold only the Conversation and can be dropped without losing anything true.
- **One Deployment object** holds the list of Contexts with their names and accent colours, the Connections, the Devices with their push subscriptions and switches, the spend cap, the month's running spend total, the monthly spend totals of deleted Contexts, when the last Backup was made, and which Context has a Call. It holds nothing from any Journal.
- The Worker asks the Deployment object which Context a request is for, then talks to that Context's object. A Context's object reaches the Deployment object only through a closed set of calls:
  - the other Contexts' names;
  - whether a Run or a Call may start, or embedding go on, which is the cap;
  - what a Run, a Call or embedding cost;
  - what a Run or a Call found of its provider's key;
  - notify the Devices that this Context has a Brief or a Review;
  - a Call is starting here, or has ended;
  - carry a unit it holds on its way out to the Context it moves to, for a move interrupted (section 3.9);
  - it is stuck on its upgrade, or no longer (section 11).
- The Deployment object holds nothing from any Journal and never reads one. It reaches into a Context's object only to make it, to make it from its file of an Export on a restore, to rename it, to delete it, for an Export or a Backup, a move, a Run Transcript, and ending a Call there when another starts elsewhere. For an Export, a Backup or a Run Transcript it carries the file the Context's object writes and reads none of it.
- A Context's object keeps its own name, for its settings and the summary of an Effect on it. The Deployment object is its only writer, writes it before its own list, and runs its writes one at a time, so the two never disagree (ADR 0006).
- Revoking a Connection or retiring a Context takes effect on the next request.
- Each Context has its own alarm, which schedules its Brief and Review, expires its Trash, prunes its change log and the record of its Connections' calls and finishes an interrupted move.
- A jurisdiction (`eu`, `us` or `fedramp`) is chosen once at setup, optionally, for every object. It cannot be changed except by Export and restore into a new Deployment.
- An Entry is text only. Nothing but Backups needs R2.

### 9.3 What is outside the objects

Anything kept outside a Context's object is derived from it, kept per Context, and can be thrown away and rebuilt.

| Thing | Where | Notes |
|---|---|---|
| Meaning index | Vectorize, embeddings by Workers AI, on the person's account: one index, a part per Context, in no jurisdiction | Section 9.4 |
| Backups | R2 on the person's account | Section 10 |
| Offline Copy | The Device's browser storage | Section 8.8 |

### 9.4 Search

ADR 0023. From [Recall](https://github.com/nuntz/praxis/issues/21).

- One `search` tool returns one ranked list. No caller picks a mode. It is the same tool for the hand, the Agent and a Connection.
- It covers Entries, Tasks, Projects and Persons in the current Context by words. Meaning applies to Entries only. The Trash and Versions are never searched.
- It can be narrowed by date range, Project, Person and Author, together or alone:
  - a date range by when a record was made, an Entry by its time, on days in the Context's time zone, both ends included;
  - a Project to the Tasks in it and the Entries that Reference it or hold a Task in it;
  - a Person to the Entries that Mention them and the Tasks ever Delegated to them, a Task finished since among them;
  - an Author to the Entries and Tasks whose Author they are, a Connection by its name or any Connection.
  - Narrowed by a Project, a Person or an Author, no Project or Person is listed, since none is in a Project, Mentioned or made by an Author.
- Words are needed, unless a date range, a Project, a Person or an Author narrows the search, a date range by one end alone too. With none of those, it is refused, "A search needs words." With one and no words, the list is every Entry and Task the narrowing holds, no Project or Person among them, newest first, then by the same order among equals as by words, 50 to a page by the same cursor. Each has its first words as its excerpt, with no spans; meaning is not asked, and no caller is told it was left out. So the Agent answers "what is in this Project" and "what did I do in June?" in one call each.
- By words, a record holds every word given, its case and accents set aside. The last word, with nothing typed after it, also finds the words it begins, so a list follows what is being typed. Nothing typed is read as a query language. The best match comes first, and the newest among equals.
- Each result gives the record's kind, id, summary and time, an Entry's and a Task's Author, a Task's Entry, and an excerpt: one line of the words, title or name, each run of spaces and line breaks as one space, an Entry's cut around what matched, with the spans that matched, kept as follows. A word given is short when it has two letters or digits or fewer, as the index splits words, and longer when it has more. An Entry's excerpt is cut around the first place in its words that a longer word given matches, as the index matches it: at most 16 words, split at spaces and line breaks, four of them before that place, or more where the Entry ends sooner, and "…" at an end where its words go on. So "log in" shows the "log" further on, not the "in"s before it. When no word given is longer, the excerpt is the 16 words, as the index splits them, that hold the most matches, as SQLite's full-text `snippet()` cuts them. A span is a short word's when every word given that matches it is short. Spans with no letter or digit between them are a run, and a run is kept whole when it holds a span that is not a short word's; a run of short words' spans alone is not, so "log in" marks "to log in" and not the "in" of "a user in the domain", nor the "inside" its last word begins. When every word given is short, as "Al" or "to do", every span is kept. Neither the excerpt nor its spans change what is found or its order. The record itself is read by its id.
- A Task and a Project found carry where they stand, so no caller needs a read per hit to know whether one is still open: a Task its Due Date, Defer Date, Recurrence and derived state with its reason, as `get_task` gives them; a Project its Due Date and state as `get_project` gives them, and its count of actionable Tasks and its flag for no open Task, as `view_attention` gives them for an open Project. A Person found carries no state.
- By meaning, an Entry is found when the meaning index holds it alike enough to the words given, by a measure fixed in code with the model, whether or not it holds them. The two are one list: each record scores by its place in the list by words and its place in the list by meaning, added, so an Entry found both ways comes before one found either way alone at the same place. An Entry found by meaning alone has its first words as its excerpt, with no spans.
- The words index is inside the Context's object, kept by SQLite as the records and the Trash change, so no write can leave it behind. The meaning index is outside it. Its embeddings come from `@cf/baai/bge-m3` on Workers AI, chosen because it handles Entries in more than one language. The model is fixed in code and is not configuration: a release that changes it marks every meaning index stale. Nothing goes to a third party, and embedding spend counts toward the cap: Workers AI does not say what a call took, so the cost is reckoned from the length of the words, the Entries' and those searched for.
- The Context's object keeps the queue of Entries the meaning index has still to take in, kept by SQLite as the words index is: an Entry made or whose words change is queued to be embedded, and one removed for good to be taken out. The object works through it after each write and when its alarm comes, and an Entry leaves the queue only while it is as it was read. Each Context has its own part of the index, by its id.
- If the meaning index is missing or stale, search still answers from words, and tells every caller that it did, and why: there is no meaning index in the Deployment, it is being built from the Journal, it did not answer, or the month's spend has reached the cap.
- A saved Entry is findable by words at once and by meaning shortly after. A deleted Entry leaves both indexes at once and returns on restore: its embedding stays in the index while it is in the Trash and search never returns it, so a restore needs no embedding again. One removed for good leaves the index.
- The person can start a full rebuild from settings, `rebuild_search_index`: every Entry is queued afresh, and search answers from words until it is done. It changes no record and leaves no Effect. A Context's object made before the meaning index, or under another embedding model, does the same as it wakes.

### 9.5 Live updates

- The PWA holds one WebSocket to its current Context's object, which hibernates when idle.
- It carries two things, both downward: the Effects of each change in that Context, from which the PWA patches what it shows, and the Conversation: the Agent's answer as it is written, only what was added to it each time, placed where the answer so far ends, to a screen that asks for it so, and all of it so far each time to an earlier screen still open, which draws what it is given as the whole answer; each Message once it is whole, a Brief or Review gone once a newer one replaced it, and the Conversation cleared. As each tool call of a Run answering the person's Message ends, it carries how many have ended in that Run, with the Message it answers, and none of the call's words or which tool it was (ADR 0010), to a screen that asks for it so; an earlier screen, which knows no such thing, is sent none. A Brief or a Review, which answers no Message, sends no count.
- On opening, it first says where the change log stands, then, part-way through a Run answering the person, how many tool calls it has made so far, once one has ended, and, part-way through an answer, all of it so far. One opened after the Run has ended is given neither. A screen given a piece of an answer that does not go on from what it has, as when something was missed, opens its channel again at once and is given all of it so far. Each change after comes with the cursor after it, as `list_changes` would give it.
- Nothing travels up it. Every send is a tool call, and anything sent up closes it.
- A PWA that was away catches up from `list_changes` and `list_messages`, and is given an answer still being written whole as its channel opens again. One that ended meanwhile is read as its Message.
- Switching Context closes the socket and opens one to the other object.
- A Connection has no live channel. It polls `list_changes`.

## 10. Export, Backup and retention

ADR 0018.

### 10.1 The file

- An **Export** is an archive in a documented JSON format of Praxis's own (`docs/export-format.md`), stamped with a format version: one file for the Deployment and one per Context. It is always the whole Deployment. Only the person's hand makes one.
- A **Backup** is the same file, made by the system once a day into R2 and deleted after 30 days. Always on, with no switch.
- **In**: each Context's Entries, Tasks and their events, Projects, Persons, References, Mentions, Follow-up links, Recurrences and Standing marks; every Entry's Versions; the Trash with each item's clock; each unit on its way out of a Context, marked as moving; Run records, without which changes each made, since those are lines of the change log; each Context's time zone, its Brief and Review times and its Notification switch, in its own file. From the Deployment: the Contexts with their names and accent colours, whether each is retired; the spend cap; the monthly spend totals of deleted Contexts; Connections.
- **Out**: every Conversation and the runtime's record of it, the change log, the record of a Connection's calls, Devices and push subscriptions, both provider keys.
- An Entry in the file is its plain words plus its links as data.
- The words go out as typed, with an image as its address only. There is no Export of the Journal as Markdown files, no per-Context Export and no encryption of Praxis's own.

### 10.2 Restore

- One way only: whole, with ids kept, into a Deployment that holds nothing yet, by the person's hand during setup. No merge, and no restoring one Context into a live Deployment. The screen offers it in place of making the first Context, through `restore_export`, which takes the zip as it was downloaded or as a Backup is kept, and is refused once the Deployment holds a Context, a Connection, a cap the person set or any spend.
- Every record, Run record and Connection keeps its id. A Context comes back under a new id, since a Context's id is its object's and only the platform mints one: its name, accent, time zone, Brief and Review times and Notification switch are as they were, and a retired one comes back retired. Each Context's object is made from its file before the Deployment lists it, and a file that does not hold together restores nothing.
- A Connection comes back ended. Its name stays as an Author.
- The Trash's clock counts from the original delete. Anything past its 30 days is removed during the restore.
- The files of one Export are not one instant. A record caught moving between Contexts is settled by id: found in both, the destination keeps it; marked as moving with no copy elsewhere, it stays in the source. No move is left going after a restore.
- A Context restored starts with an empty change log and no record of a Connection's calls, since the file holds neither, and the restore's Effects are each Context and Connection made and the spend cap, and not the records, which the file brought whole. A Run the file holds as going cannot go on without its Conversation, and comes back failed. The month's spend against the cap starts again from the Run records the file holds, since what Calls and embedding spent is not in it. Its first Brief and Review are the first to come after the restore, and its Entries are queued for the meaning index, which search answers without until its alarm, first search or first write has built it.
- A restore reads a file whose format version is older than the code's, however old, and refuses one that is newer. It reads the zip Praxis writes, and one a system's archiver made again of its files, deflated.
- Point-in-time recovery of an object is an operator's escape hatch described in the docs (`docs/deployment.md`), not a feature.

### 10.3 Backups on the screen

Settings shows when the last Backup was made, from `get_last_backup`. When none has succeeded for three days a standing Notice appears in Attention, leading to Backups and Export in settings. It is not a Notification.

- The three days count from the last Backup made or, before any, from the first Context made. A day the daily trigger did not fire counts as one that failed.
- Each day's Backup, made or failed, deletes those made 30 days or more before it, so a record removed for good outlives its 30 days in no Backup.
- The daily trigger fires at 03:00 UTC, and a Backup is named after the day it was due, `praxis-export-YYYY-MM-DD.zip`, the name an Export downloads under.

### 10.4 Deleting a Context

- Offered only for a retired Context, by the person's hand, after typing its name and being offered an Export. `delete_context` takes the name as typed, and refuses one that is not the Context's.
- It removes the object's whole storage, its part of the meaning index and its Connections, each Connection an Effect by rule. No Trash, no way back.
- Its Run records go. Its spend stays as monthly totals with no name attached.
- It is refused, with nothing deleted, while a Run is going in the Context, while it holds a record on its way out to another Context (section 3.9), and when the meaning index does not answer: only waiting mends any of these. An Entry already taken out of the index when it stopped answering is queued to go back in, so the index is whole again should the Context be brought back.
- The screen says that Praxis cannot reach a file the person downloaded, and that its files in Backups go as those Backups age out.

### 10.5 How long things are kept

| Thing | Kept |
|---|---|
| Entries, Tasks, Projects, Persons | Until deleted |
| An Entry's Versions | As long as the Entry exists |
| The Trash | 30 days from the delete, or until emptied |
| The change log | 90 days |
| The record of a Connection's calls | 90 days |
| Run records and Call records | For good |
| Conversation text | Until the person clears that Conversation |
| Backups | 30 days, except the last one holding a stuck Context |
| A caller's key for a write | 30 days |
| An Unsent write | Until sent or discarded |
| Sound | Never |

## 11. Upgrades

ADR 0019.

- Each object upgrades its own tables when it wakes, before it serves anything, by a ladder of numbered steps. One ladder for a Context's object and one for the Deployment object.
- The ladder goes forward only and reaches back to the first release for good. A released step is never edited, dropped or squashed. There are no down steps. A fix to a bad step is a new step. Skipping releases needs no ceremony.
- There is no sweep at deploy: the daily Backup wakes every object, retired Contexts included.
- Each step is its own transaction. Before its first pending step an object notes the platform's point-in-time bookmark, which it keeps and logs. A new object, holding nothing, is made rather than upgraded and notes none.
- A release is the commit CI deploys, which names it to the Worker.
- **A step changes shape, never meaning.** It writes nothing to the change log, has no Author, makes no Version and never touches an Entry's words: a Context's object checks this around each step, and a step that does any of it fails. Reads through a tool return the same before and after, apart from what the release adds. A change in meaning to existing records is a rule of the release that this spec states.
- A step carries across what the Export does not hold: the change log, the record of a Connection's calls, Devices and their push subscriptions, and a Connection's standing.
- A step never migrates anything outside the object. When a release changes what the meaning index holds, the step marks it stale and it is rebuilt.
- **A failed step** leaves the object whole on the earlier step, serving nothing, reads included, until a fixed release is deployed. So does an object that finds its tables newer than the code.
- **A stuck Context** is named in a standing Notice, and the other Contexts keep working. It says so itself as it wakes, and the daily Backup finds it out too. Everything on its clock stops: no Brief or Review, no Trash expiry, no finishing of an interrupted move. It tries again only when woken under a different release, and its clock starts again at once when it comes back. The last Backup that holds it is kept past 30 days until it upgrades, and the Notice says so.
- A stuck Context writes no file. An Export the person makes is refused, since it is always the whole Deployment. The daily Backup carries on without it, its listing and its Connections left out of the Deployment's file. It cannot be renamed or deleted, and a move into it is refused.
- **A stuck Deployment object** means nothing can be routed. The Worker shows one plain page saying the upgrade failed and under which release.
- **A deploy is a one-way door** once any object has woken under it. There is no gradual rollout. Going back is by fixing forward, or by restoring a Backup into a fresh Deployment.
- The deploy (section 12, ADR 0026) checks that a Backup from the last day exists, the one the daily trigger was last due to make, and stops with a warning if not, before anything changes. The person overrides it with a line `Deploy-Without-Backup: yes` in the message of the commit pushed. The line goes past a missing Backup only, never a check that cannot read the bucket. A first deploy has nothing to check.
- The runtime's tables are not on the ladder. A runtime that cannot open its tables never blocks the Journal: the screen and Connections keep working, the Conversation shows as unavailable, and starting it afresh is the person's choice, by clearing it (section 5.8). Until then the Agent takes no Message there, and no Brief or Review runs.
- The Export's format version is a separate number with its own ladder, which brings an old file forward as it is read and reaches back to format 1 for good. Each of its steps is a file of its own, numbered by the format it reaches, never edited once released.

## 12. Setup and configuration

ADR 0009, 0017, 0018, 0021, 0026. The mechanics follow [mise](https://github.com/nuntz/mise): Pulumi, a setup wizard, and Deployment configuration kept outside the repo, in a Pulumi ESC environment. The repository's CI deploys on every push to master: Pulumi makes everything around the Worker, then `wrangler deploy` makes the Worker and its Durable Object classes with the vars and secrets Pulumi gives. `docs/deployment.md` walks through it.

The setup wizard:

- Creates the Worker, the Durable Object classes, the R2 bucket for Backups and the meaning index.
- Creates one Access application for the hostname, with Google as the way in for the person's own address and no other, switches on managed OAuth, lists the redirect addresses of Claude and ChatGPT (the latter with a wildcard), and allows clients on localhost and loopback.
- Offers the jurisdiction, once: `eu`, `us`, `fedramp` or none. A deploy that would change it fails before changing anything.
- Takes the Agent's provider key and the model's name, both optional, and says to set a spend limit with the provider.
- Takes the voice provider key, optional, and says what reaches that provider.
- Says the monthly spend cap starts at 20 US dollars, and where on the screen to change it.
- Makes the Web Push signing key pair.
- Leads the person to the screen, signed in through Access, to make the first Context with its name, time zone and accent colour, through `create_context`, or, in its place, to restore an Export or a Backup there (section 10.2).

Changing a key or the model is a change to the configuration and a deploy, never something done in Praxis.

## 13. Testing

ADR 0015, 0019, 0020, 0021.

**Layers.**

- `bun test` for the pure domain package. Direct tests there only where the input space is too large for scenarios: a Task's derived state and its reason, Recurrence dates, the shapes an Entry's words can take on the way in, parsing an Inline Task and what the person types to link something, following an anchor, or a place, through a change to the words, comparing the words now with those a tap brings, as a Version and a Held Change do, and folding what it leaves unchanged, and what the Markdown renderer lets through: the set, the addresses and when an image loads.
- `bun test` for the PWA, for fifteen things only. The design tokens: every text pairing the design system names is at least 4.5:1 in light and in dark, for all six accents, since the browser's accessibility check sees only the accent the screen shows. Then the screen's end of the live channel: reconnecting and catching up, since a journey cannot stage a dropped channel or a log pruned since reliably. And what the screen stores for a later load: every shape a release stored under each key reads through the current screen's reader, since a journey would store only the shape the current release does. And how what a search found is grouped by kind: an Entry found only by meaning is set apart only where meaning was asked, never in an answer from words alone, since a journey cannot have the meaning index leave out one answer. And how search waits for a pause in typing: a word typed a letter at a time is one `search`, since a journey could count the calls only by timing its keystrokes. And how a day is said short, as Attention's rows and a Task's Delegated mark say it: with a year only for another year than today's, since a journey sees only this year's today. And how a dated day is named, as the Journal's captions and the weeks ahead's days head it: its weekday whole and its month short, with a year only for another year, since a journey sees a day of another year ahead only in the last weeks of December. And how Changes says what happened: each Effect read with its change's tool, and each read tool, in words, since a journey would stage each tool's change to see one line. And what of a column is shown above a phone's keyboard, the one reckoning an Entry's page and the composers share: placed by the visual viewport's `pageTop` less `scrollY`, from iOS's reading as from a standard browser's, and the column shown whole while the page is pinched in, past a scale of 1.01, never for a reading a hair over 1 as WebKit gives after a rotation, since Playwright's phone emulation has no keyboard. And where Entries refused come back into the Journal's composer: in the order sent, ahead of what was typed since, each pick on its words, with the composer shown and after a switch of Context, since a journey cannot time a second refusal between keystrokes. And where the focus goes in Attention's list as a read, a page shut, an undo or a finish changes it, and whether the list scrolls: to the row a read took away drawn afresh, its record's row elsewhere, the row now in its place, the one before or Attention's heading, the scroll kept; to a page's row, scrolled into view once the page's change is read; to the row an undo brought back, or the list until a read draws it, since the cases are too many for journeys alone and each journey stages one. And the release watch, with a fake service-worker container, clock and visibility: the first claim of a screen no service worker controlled is no Release and a later claim is, said once; it asks for a newer one on opening, on coming into view and every 15 minutes in view, at most once a minute and never while hidden, since a journey cannot wait 15 minutes, nor count the browser's checks without timing them. A journey stages a Release for real, the journey Worker serving a service worker of another Release to a browser that carries its cookie (`e2e/release.spec.ts`). And whether Escape in a composer's field leaves it for the composer's box: never while an input method composes, as `isComposing` or `keyCode` 229 says, nor in the moment after its composition ends, since a journey cannot drive an input method. And how a view's read is followed, against a tool and a live channel the test holds, on Solid's browser build (`--conditions browser`), where a signal set notifies what follows it: a read overtaken by a later read, by a change or between two pages is dropped, a read's failure is kept apart from a write's refusal and ends only at a read shown, each failure is counted, the same words twice as two, and with no network the view shows what it keeps offline or says it is unreachable, since a journey cannot land reads in the order it chooses. And which answer of a read wins, as `latestRead()` keeps it: a later read's over one sent before it, and one a change overtook is sent again, since every read on the screen rests on it.
- Vitest in real workerd for anything touching a Durable Object or SQL. A test can stand up several Context objects and the Deployment object.
- No domain or tool code reads the real clock. A test sets the time and the Context's time zone and fires alarms itself.
- CI never calls a model.

**At the tool seam.**

- A test calls a tool through the registry as one of the five callers against a real Context object, and asserts only the result, the Effects and later reads. Tests never read tables and never seed by writing rows.
- **The oracle**: the harness wraps every write, snapshots the domain tables before and after, and fails unless the difference is exactly the Effects returned and the change log holds the same Effects with the right caller. A refused, stale or repeated-key call changes nothing. A Context made by `restore_export` holds what its file held, which no Effect names: it starts with an empty change log, and its test reads the file back through `make_export`. A held call changes nothing but its Held Change. It sees a record as a caller does: one sent to the Trash, or removed from it for good, is deleted, and one restored is made. It remembers each record that leaves a Context, removed for good or moved away once the move has finished, and when the Context's alarm wakes it 30 days on, fails if any text in any of its tables still holds that record's words or summary, reading every table without naming one, except the Conversation's, kept until the person clears it (section 5.8). After every call and every wake it fails a Context that holds a row its alarm removes by age, a key, a change, a Connection's call, an item in the Trash or a move taken in, with no alarm armed, since nothing would then remove it; a stuck Context, whose clock stops, is let off.
- **Offering**: checked against the tables of sections 4.10 and 4.11, kept by hand in the repo. A generic test calls every tool as every caller, and every tool offered to the Agent or the clock again in a Run or a Brief on a scripted model, since their calls reach the registry through the Agent's runtime.
- **Guard**: CI fails when a tool has no row in the offering table or no seam test naming it. No line-coverage threshold.
- **No words leave**: tests seed Entries and Messages with marker strings, and the harness fails any test where a marker appears in anything logged, in a Notification or in a Run record, as kept or as `list_runs` and `get_run` give it. Once `clear_conversation` succeeds, it fails any marker left in the runtime's tables: the Conversation is dropped, not hidden.

**The Agent.** A scripted model plays fixed tool calls and text through the real runtime loop in workerd. What the Agent says or chooses is never asserted in CI. Evals are a small set of seeded Journals, each with a request and a good outcome, judged on tool calls and Effects, run by hand against the real model with the person's own key when the prompt, the tool descriptions or the model changes (`bun run evals`, `apps/worker/test/agent-evals.ts`): recording the person's words verbatim as one Entry, splitting on a plain change of subject, leaving a Held Change, marking a Standing Entry only when asked and never unasked, and saying to switch when asked about another Context. CI never runs them, but holds each one's judge to passing a scripted good outcome and failing a scripted bad one, which asserts the judge and not the Agent. The voice model's instructions have their own, run by hand in real Calls when they or the voice model change: it hands over a request and not a greeting, says nothing of the Journal, speaks the answer it is given, stops when talked over, and whether a sound such as a sigh is written out (`docs/voice-evals.md`). The Device's end of a Call is checked by hand on a phone there too, when it changes: the screen kept awake past Auto-Lock, and the person's own lock ending the Call.

**MCP.** A real MCP SDK client over Streamable HTTP against the Worker in workerd, with tokens signed by a test key. It asserts the tool list equals the Connection column, held calls are refused with the error saying what to do instead, a read-only Connection gets no writes, an ended Connection is refused on its next call, and a Connection reaches only its own Context.

**The browser.** A Playwright suite runs in CI on every push to master, once a change has merged rather than on its pull request, and on a branch by hand; locally before a change to the screen goes up, against the built PWA served by the real Worker behind a stand-in for Access, which refuses what a browser asks for without its sign-in as Access does, and sends a lapsed sign-in to a login page that returns the browser to the address it was at, at desktop and phone width, beside the checks that gate the deploy rather than among them: each journey runs once and is retried once, a journey that passes on its retry is reported flaky, and one is worked only when it keeps coming back (`docs/flaky-journeys.md`). A screen that breaks is seen on the next visit and mended by the next push; what a deploy cannot undo is the upgrade, held by the tests that gate it (Upgrades, below). Journeys: record an Entry with an Inline Task; finish a Task from Attention; ask the Agent for a change and see the screen patch; tap a Held Change; restore from the Trash; make a Connection; and the offline journeys of ADR 0015. Each journey also runs an automated accessibility check, in light and in dark, except in the run under load, run by hand, where it found nothing the push's run does not and took the time the journeys need. A guard in the screen's own code, such as the Offline Copy's fetch, is tested by a journey that holds the answer it races, not by a test of the PWA's own. Since there is one Call at a time for the Deployment, a journey that starts a Call holds a lock across the suite's workers for the whole of it (`e2e/one-call.ts`). Playwright's phone emulation has no on-screen keyboard, so a page with text fields, an Entry's or a Task's, is checked by hand on an iPhone when it changes: the caret and the page's Save stay in reach as the words run past the fold, and the page does not zoom; so is a composer, when it changes: the caret and the send stay in reach as the words grow (`docs/phone-pages.md`). Playwright's WebKit shares no layout code of iOS Safari's own, so a change to the screen's styles is opened on an iPhone too, through a loop that serves the build and hears from the page whether it drew or froze (`scripts/phone-loop.ts`): in #187 Attention drew nothing on an iPhone while every journey passed.

**Fakes.** Five things are faked: the model, the voice provider (on the Device, with scripted text and no sound), the Web Push sender, the Access key set, and the meaning index, Workers AI and Vectorize together, which takes words a test says mean alike to be alike. Each adapter has one contract suite, run in CI against the fake and by hand against the real service. The voice provider is faked at the Context's object too, which sets every Call up at it and closes a session there, keeping what the voice was given to say first, and its contract runs in the browser suite (`e2e/voice-contract.spec.ts`), since the Device's channel to the provider is WebRTC, and against the real provider when given `VOICE_API_KEY` by hand: it holds the Device to sending only the Agent's answer, under an open handover, and the end of the Call, and checks by hand that the provider refuses anything else from the Device. The meaning index is bound only by the deploy, never in `wrangler.jsonc`, since a binding to either reaches the account even in tests; its contract by hand runs under a configuration of its own that binds both remotely. The bucket of Backups is not faked: it is workerd's own R2, outside the objects like a Device's push service, so a test reads what is kept there, and can make it refuse to keep anything, to see what a failed Backup leaves.

**Upgrades.** Each release that adds a step commits one fixture: a Context object and a Deployment object filled by a fixed scenario run through the tools, saved as a dump beside the Export it produced, and named by the tops of its two ladders, since a release that adds no step has the tables of the one before. The upgrade test wakes every fixture under the current code and checks the tables' shape, the Export brought forward, a few reads, and a step made to fail, and fails when the current ladders have no fixture. A guard fails CI when a released step's text changes, when one is gone, or when a step imports anything, and holds the Export format's steps (`packages/domain/src/format-steps/`) the same way. What the screen stores on a Device for a later load has its own fixtures, one for each shape a release stored under each key, the text as stored; the same kind of guard fails CI when a released one changes or is gone, and the PWA's test fails when a key has none or the current screen stores a shape its last one does not have.

**By hand, per Deployment.** Real Access with real hosted clients, each client's token carrying the person's address, Web Push delivery, install to the Home Screen, real Calls, and a share into Praxis already open on Android adding to the draft there, which holds only where the browser honours the launch handler (section 8.9).

## 14. Out of scope

- Migrating data from the predecessor. The spec only has to not make it impossible.
- More than one user per Deployment, and any sharing.
- Attachments on an Entry.
- Unprompted work the person defines.
- Static credentials and callers with no browser.
- The Agent reaching outside tools ([Praxis as an MCP client](https://github.com/nuntz/praxis/issues/27)). Nothing is reserved for it.
- Email-in, an ambient display, and ways in with no browser.
- Times of day on a Due Date, and reminders.
- An Export of the Journal as Markdown files.

