import type { Task, ToolOutput, ToolResult } from "@praxis/domain";
import { type Accessor, createComputed, createEffect, on, onCleanup, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { answersSoFar } from "./answers.ts";
import { type FollowedRead, followedRead } from "./followed-read.ts";
import { useCallTool, useContextId } from "./tools.ts";
import { onSent, toSend, unsent, unsentFinishOf } from "./unsent.ts";

/** The views Attention shows: its own sections, and the weeks ahead opened from its Due section. */
type AttentionTool = "view_attention" | "view_ahead";

/** A view as read, and how many finishes and Reopens were answered as that read was sent. */
type ReadView<V> = { view: V; answersIn: number };

export type FollowedView<V> = FollowedRead<ReadView<V>> & {
  /**
   * The view as last read, without the Tasks finished Unsent on this Device: a store, each read
   * placed in it by id, so what a read leaves unchanged keeps its place on the screen.
   */
  view: Accessor<V | null>;
  /** How many answers the view shown can hold: a Task answered since is as its answer said. */
  answersIn: Accessor<number>;
};

/**
 * One of Attention's views, read through `followedRead()` as each of them is (section 8.3), with
 * what is Attention's own:
 *
 * - It reads again on any change whose Effects are not all on Entries, since an Entry's words move
 *   nothing in it, and once a finish this Device sent for its Context is in. So it does once any
 *   round control's finish or Reopen is answered, wherever it was pressed: until then its rows show
 *   the Task as answered (`answersIn`), and a read sent after the answer always follows to settle it.
 * - A Task finished Unsent leaves it at the tap, before the server has heard (section 8.8), with
 *   nothing read.
 * - A read that fails but for want of the network says so in the view's words (`failedSaid`). A
 *   change refused from it is Attention's said line's to say, not the view's.
 * - Each read is reconciled into what is shown, a Task or Project matched by its id, so a row a
 *   read leaves unchanged keeps its element, and the focus on it (WCAG 2.4.3).
 *
 * Each view is its own shape, so it says how to drop those Tasks from it: `without` is given the
 * view as read and whether a Task is finished Unsent, and is called only when some Task is, so with
 * none the view is left as read. Its lists' items that only hold a record, such as Due's, are
 * given the id of the record they hold by `keyed`, so they are matched by it too.
 */
export function followAttentionView<N extends AttentionTool>(options: {
  tool: N;
  without: (view: ToolOutput[N], finishedUnsent: (task: Task) => boolean) => ToolOutput[N];
  /** The view with each item of its lists that is not itself a record given an `id` (`keyedBy`). */
  keyed: (view: ToolOutput[N]) => ToolOutput[N];
  /**
   * With no network, what to show in its place, or null to say it is unreachable. Asked only of the
   * read whose answer would be shown.
   */
  offline?: () => ToolOutput[N] | null;
  /** What a read that fails but for want of the network says, in the view's words (section 8.3). */
  failedSaid: string;
  /** Each view shown, and whether it was the one `offline` gave. */
  onShown?: (offline: boolean) => void;
}): FollowedView<ToolOutput[N]> {
  type V = ToolOutput[N];
  const callTool = useCallTool();
  const contextId = useContextId();
  // How many answers were in as the last read was sent, shown yet or not.
  let sentWith = 0;
  const followed = followedRead<ReadView<V>>({
    async read(): Promise<ToolResult<ReadView<V>>> {
      const answersIn = untrack(answersSoFar);
      sentWith = answersIn;
      // Neither view takes anything but its defaults, and `N` is the tool called, so its answer
      // is its view.
      const result = await callTool<AttentionTool>(options.tool, {});
      if (!result.ok) return result;
      return { ok: true, value: { view: options.keyed(result.value as V), answersIn } };
    },
    // A change to a Task, a Project, a Person a Task is Delegated to, or the Context, whose time
    // zone moves today, moves the view. An Entry's words move nothing in it.
    readAgainOn: (change) => change.effects.some((effect) => effect.kind !== "entry"),
    offline(): ReadView<V> | null {
      const held = options.offline?.() ?? null;
      if (held === null) return null;
      // Shown for a read that failed, it holds no answer in since the last one shown; shown first,
      // as on coming back to its Context, it is all there is to go by.
      const answersIn = untrack(followed.answered)?.answersIn ?? untrack(answersSoFar);
      return { view: options.keyed(held), answersIn };
    },
    failedSaid: options.failedSaid,
    onShown: (offline) => options.onShown?.(offline),
  });

  const [shown, setShown] = createStore<{ view: V | null }>({ view: null });
  createComputed(() => {
    const last = followed.answered()?.view ?? null;
    const finishesToSend = unsent().some((write) => write.kind === "finish" && toSend(write));
    const view =
      last && finishesToSend
        ? options.without(last, (task) => unsentFinishOf(task.id) !== null)
        : last;
    // A copy, since the store changes what it is given in place: the read itself, and the Offline
    // Copy's view, stay as they were.
    setShown("view", reconcile(view && structuredClone(view), { key: "id" }));
  });

  // A finish sent from this Device moves the view as any change to a Task does.
  onCleanup(
    onSent((sent) => {
      if (sent.context === contextId && sent.kind === "finish") void followed.read();
    }),
  );
  // So does a finish or a Reopen answered, unless what sent it reads the view itself, as the said
  // line's Reopen does once its answer is in: looked at once that has had its turn, so one is sent.
  createEffect(
    on(
      answersSoFar,
      (answered) => {
        const turn = setTimeout(() => {
          if (sentWith < answered) void followed.read();
        });
        onCleanup(() => clearTimeout(turn));
      },
      { defer: true },
    ),
  );

  return {
    ...followed,
    view: () => shown.view,
    answersIn: () => followed.answered()?.answersIn ?? 0,
  };
}

/**
 * An item of a view's list that only holds a record, such as `{ kind: "task", task }`, given an id
 * from the record it holds, so a read is matched to it as to a record.
 */
export function keyedBy<T extends object>(item: T, id: string): T {
  return { ...item, id };
}
