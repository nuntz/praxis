import type { ContextListing } from "@praxis/domain";
import { entryPageIn, pageLosses } from "./kept-page.ts";
import { editorLoss, typedInUndrawn } from "./unsent.ts";

/**
 * What a reload would lose of what the screen keeps and does not draw (section 8.8): what is typed
 * on an Entry's page or in an Unsent Entry's editor, each line naming the Context that keeps it.
 * What is drawn says so itself. The Context shown is not named, as while its columns wait for its
 * time zone.
 */
export function keptUndrawn(shown: string | null, contexts: ContextListing[]): string[] {
  const named = (context: string) =>
    context === shown ? null : (contexts.find((each) => each.id === context)?.name ?? null);
  const pages = entryPageIn.all().flatMap(([context, { page }]) => {
    const kept = page();
    return kept === null || kept.isDrawn() ? [] : pageLosses(kept, named(context));
  });
  return [...pages, ...typedInUndrawn().map((context) => editorLoss(named(context)))];
}
