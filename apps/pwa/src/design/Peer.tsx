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
  /** Beside the title: a count, or what the column is about. */
  aside?: JSX.Element;
  /** At the header's end, after the aside: Attention's Close, in between. */
  end?: JSX.Element;
  /**
   * Given, the heading takes the focus from code (`tabindex="-1"`), and is described by the aside,
   * so a screen reader reads the title and its count together: Attention's, as it opens in between.
   */
  headingRef?: (heading: HTMLHeadingElement) => void;
  /** The key that brings the heading the focus, declared on it: Attention's `a`. */
  headingKey?: "a" | undefined;
  /** Out of reach of Tab, a pointer and a screen reader, as under Attention opened in between. */
  inert?: boolean | undefined;
  onKeyDown?: (event: KeyboardEvent) => void;
  children?: JSX.Element;
}) {
  return (
    <section
      id={props.id}
      class={`peer ${props.id}`}
      aria-labelledby={`${props.id}-heading`}
      inert={props.inert}
      onKeyDown={(event) => props.onKeyDown?.(event)}
    >
      <header class="peer-header">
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
        {props.end}
      </header>
      {props.children}
    </section>
  );
}

/**
 * What a peer holds, scrolling under its header and whatever stands under it, such as the search's
 * chips. Scrolled away from its top, what it holds is cut at its top edge, which then has a hairline;
 * at the top it has none.
 */
export function PeerBody(props: {
  class?: string;
  ref?: (element: HTMLDivElement) => void;
  children?: JSX.Element;
}) {
  const [scrolled, watch] = createScrolledAway();
  return (
    <div
      class={props.class ? `peer-body ${props.class}` : "peer-body"}
      data-scrolled={scrolled() ? "" : undefined}
      ref={(element) => {
        props.ref?.(element);
        watch(element);
      }}
    >
      {props.children}
    </div>
  );
}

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
