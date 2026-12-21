import { type Accessor, createSignal, type JSX, onCleanup } from "solid-js";

/** The three peers, which are also a phone's three tabs. */
export type PeerId = "attention" | "journal" | "conversation";

/**
 * One of the three peers of the main screen (section 8.1): a panel on the ground, titled, with
 * what it holds beneath. None hosts another. Which ones show at a width is the screen's layout.
 */
export function Peer(props: {
  id: PeerId;
  title: string;
  /**
   * At the header's start, in the title's place: the side panel's tabs, from 720px to 1799px,
   * where the title is kept for a screen reader with nothing drawn.
   */
  tabs?: JSX.Element;
  /** Beside the title: a count, or what the column is about. */
  aside?: JSX.Element;
  /**
   * Given, the heading takes the focus from code (`tabindex="-1"`), and is described by the aside,
   * so a screen reader reads the title and any count together: Attention's, as `a` focuses it, and
   * the Journal's, as a phone's tab gone with the phone's layout hands the focus on.
   */
  headingRef?: (heading: HTMLHeadingElement) => void;
  /** The key that brings the heading the focus, declared on it: Attention's `a`. */
  headingKey?: "a" | undefined;
  onKeyDown?: (event: KeyboardEvent) => void;
  children?: JSX.Element;
}) {
  return (
    <section
      id={props.id}
      class={`peer ${props.id}`}
      aria-labelledby={`${props.id}-heading`}
      onKeyDown={(event) => props.onKeyDown?.(event)}
    >
      <header class="peer-header">
        {props.tabs}
        <h2
          ref={(heading) => props.headingRef?.(heading)}
          id={`${props.id}-heading`}
          class="peer-title"
          tabIndex={props.headingRef ? -1 : undefined}
          aria-describedby={props.headingRef ? `${props.id}-aside` : undefined}
          aria-keyshortcuts={props.headingKey}
        >
          {props.title}
        </h2>
        <span id={`${props.id}-aside`} class="peer-aside">
          {props.aside}
        </span>
      </header>
      {props.children}
    </section>
  );
}

/**
 * What a peer holds, scrolling under its header and whatever stands under it, such as the search's
 * chips. Scrolled away from its top, what it holds is cut at its top edge, which then has a hairline;
 * at the top it has none. Given `reachedAs`, while it scrolls with nothing in it to focus, as an
 * empty Conversation does on a phone held sideways, it takes the focus itself, by that name, so
 * the keyboard scrolls it too.
 */
export function PeerBody(props: {
  class?: string;
  ref?: (element: HTMLDivElement) => void;
  reachedAs?: string;
  children?: JSX.Element;
}) {
  const [scrolled, watch] = createScrolledAway();
  const [unreached, setUnreached] = createSignal(false);
  const reach = (element: HTMLElement, name: string | undefined) => {
    if (name === undefined) return;
    let frame = 0;
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setUnreached(
          element.scrollHeight > element.clientHeight && element.querySelector(FOCUSABLE) === null,
        ),
      );
    };
    const sized = new ResizeObserver(check);
    sized.observe(element);
    const changed = new MutationObserver(check);
    changed.observe(element, { childList: true, subtree: true });
    onCleanup(() => {
      cancelAnimationFrame(frame);
      sized.disconnect();
      changed.disconnect();
    });
  };
  return (
    <div
      class={props.class ? `peer-body ${props.class}` : "peer-body"}
      data-scrolled={scrolled() ? "" : undefined}
      {...(unreached() ? { role: "group", "aria-label": props.reachedAs, tabIndex: 0 } : {})}
      ref={(element) => {
        props.ref?.(element);
        watch(element);
        reach(element, props.reachedAs);
      }}
    >
      {props.children}
    </div>
  );
}

/** What the keyboard reaches by Tab in a peer's body. */
const FOCUSABLE =
  "a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select, summary, [tabindex]:not([tabindex='-1'])";

/**
 * Whether what scrolls is away from its top, for the hairline at its top edge: a peer's body, and
 * a page pushed over Attention, which keeps the column's edge. Its second is the scroller's `ref`.
 */
export function createScrolledAway(): [Accessor<boolean>, (element: HTMLElement) => void] {
  const [scrolled, setScrolled] = createSignal(false);
  const watch = (element: HTMLElement) => {
    const heard = () => setScrolled(element.scrollTop > 0);
    element.addEventListener("scroll", heard, { passive: true });
    // Shown again, or changed in size, it may be at another place with no scroll heard.
    const observer = new ResizeObserver(heard);
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  };
  return [scrolled, watch];
}
