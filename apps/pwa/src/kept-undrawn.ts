import type { ContextListing } from "@praxis/domain";
import { agentDraftIn, draftLoss } from "./agent-draft.ts";
import { entryPageIn, pageLosses } from "./kept-page.ts";
import { editorLoss, typedInUndrawn } from "./unsent.ts";

/**
 * What a reload would lose of what the screen keeps and does not draw (section 8.8): what is typed
 * to the Agent, on an Entry's page or in an Unsent Entry's editor, each line naming the Context that
 * keeps it. What is drawn says so itself. The Context shown is not named, as while its columns wait
 * for its time zone.
 */
export function keptUndrawn(shown: string | null, contexts: ContextListing[]): string[] {
  const named = (context: string) =>
    context === shown ? null : (contexts.find((each) => each.id === context)?.name ?? null);
  const drafts = agentDraftIn
    .all()
    .flatMap(([context, kept]) =>
      kept.isDrawn() || !kept.holdsWords() ? [] : [draftLoss(named(context))],
    );
  const pages = entryPageIn.all().flatMap(([context, { page }]) => {
    const kept = page();
    return kept === null || kept.isDrawn() ? [] : pageLosses(kept, named(context));
  });
  return [...drafts, ...pages, ...typedInUndrawn().map((context) => editorLoss(named(context)))];
}

const inAList = new Intl.ListFormat("en-GB", { type: "conjunction" });

/**
 * What was typed in a Context and not saved, on an Entry's page and to the Agent, as the form that
 * deletes the Context says it goes too (section 10.4), or null where there is nothing.
 */
export function typedThere(context: ContextListing): string | null {
  const page = entryPageIn(context.id).page();
  const typed = [
    ...(page?.changed() ? ["your changes to an Entry's words"] : []),
    ...(page?.typed() ? ["your new Task for an Entry"] : []),
    ...(agentDraftIn(context.id).holdsWords() ? ["your words to the Agent"] : []),
  ];
  if (typed.length === 0) return null;
  return `You typed here and did not save: ${inAList.format(typed)}. Bring ${context.name} back first to keep them.`;
}
