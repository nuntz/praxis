import {
  type Alignment,
  type ImageLoading,
  type MarkdownBlock,
  type MarkdownInline,
  renderMarkdown,
  renderMarkdownGrowing,
} from "@praxis/domain/markdown";
import type { LucideIcon } from "lucide-solid";
import ImageIcon from "lucide-solid/icons/image";
import ImageOffIcon from "lucide-solid/icons/image-off";
import { createMemo, createSignal, For, type JSX, Match, Switch } from "solid-js";
import { Dynamic } from "solid-js/web";
import { showCut } from "./cut.ts";
import { directionOf } from "./own-direction.tsx";

/**
 * Words as the screen shows them: an Entry's, and an Agent's Message's, which is shown as an
 * Entry's words are (section 8.5). They are rendered as Markdown from the fixed set of section
 * 8.4, which `renderMarkdown` lets through, and drawn here with elements of the screen's own: no
 * word ever becomes markup. Everything typed outside the set is text, as typed. How an image loads
 * is the caller's to say, from whose hand the words are (`imageLoadingIn`), and never from them.
 * Each block takes the direction of its own words (`dir="auto"`), so a paragraph in Arabic reads
 * from the right: every block is drawn anew as the words change, so none keeps a direction found
 * for words it no longer holds (CODING_STANDARDS.md).
 */
export function Words(props: { words: string; images: ImageLoading; testId?: string }) {
  // Each is drawn afresh only when it changes, so an image tapped stays shown while the Entry
  // around it changes in other ways, and a change to its words is a new showing.
  const words = createMemo(() => props.words);
  const images = createMemo(() => props.images);
  const blocks = createMemo(() => renderMarkdown(words()));
  const drawn = createMemo(() => ({ images: images(), headings: headingsIn(blocks()) }));
  return (
    <div class="words" data-testid={props.testId}>
      {blocks().map((shown) => block(shown, drawn()))}
    </div>
  );
}

/**
 * The words of an answer being written, as they grow (section 8.5). The blocks before the last are
 * kept as drawn, a table scrolled sideways where it was, and only the last is read and drawn again
 * as words arrive, so drawing a piece costs what the piece does and not the answer so far. Words
 * that do not go on from those drawn are drawn afresh. A heading takes its element from the levels
 * used so far; the answer once written is drawn whole by `Words`.
 */
export function WordsBeingWritten(props: { words: string }) {
  // The blocks drawn and kept, the words they are drawn from, and the last block drawn after them.
  let kept: MarkdownBlock[] = [];
  let keptWords = "";
  let last: MarkdownBlock | undefined;
  let headings: Headings = () => "h4";
  const drawn: Drawn = { images: "never", headings: (level) => headings(level) };
  const shown = createMemo(() => {
    const words = props.words;
    if (!words.startsWith(keptWords)) {
      kept = [];
      keptWords = "";
      last = undefined;
    }
    const growing = renderMarkdownGrowing(words.slice(keptWords.length));
    // The last block, read again the same, is kept as drawn too.
    const fresh = growing.blocks.map((each, at) =>
      at === 0 && last !== undefined && sameBlock(each, last) ? last : each,
    );
    if (fresh.length > 1) {
      kept = [...kept, ...fresh.slice(0, -1)];
      keptWords = words.slice(0, keptWords.length + growing.lastFrom);
    }
    last = fresh.at(-1);
    const all = last === undefined ? kept : [...kept, last];
    headings = headingsIn(all);
    return all;
  });
  return (
    <div class="words">
      <For each={shown()}>{(each) => block(each, drawn)}</For>
    </div>
  );
}

/** Whether two blocks read from words are the same, so one drawn may stand for the other. */
function sameBlock(one: MarkdownBlock, other: MarkdownBlock): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/** Blocks whose words are said as a sentence of their own: each paragraph, heading, item and code. */
const SENTENCE = new Set(["P", "H4", "H5", "H6", "LI", "PRE"]);

/**
 * The words drawn in `shown` as a screen reader is told them in one go: their text, with a pause
 * between blocks, cells and lines, never run together as `textContent` runs them, since nothing is
 * drawn between them. A paragraph, a heading or an item that does not end in punctuation ends with
 * ". ", a table's cell with ", " and its row with ". " (section 8.11).
 */
export function spokenWords(shown: Element): string {
  return tidy(spoken(shown));
}

function spoken(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element)) return "";
  if (node.tagName === "BR") return " ";
  if (node.tagName === "TR") {
    const cells = [...node.children].map((cell) => tidy(spoken(cell))).filter((cell) => cell);
    const row = cells.map((cell, at) => (at < cells.length - 1 ? paused(cell, ", ") : cell));
    return ` ${paused(row.join(""), ". ")}`;
  }
  const words = [...node.childNodes].map(spoken).join("");
  return SENTENCE.has(node.tagName) ? ` ${paused(words, ". ")}` : words;
}

/** Words that end in a pause: their own punctuation, or else `pause`. */
function paused(words: string, pause: string): string {
  const tidied = tidy(words);
  if (tidied === "") return " ";
  return /\p{P}$/u.test(tidied) ? `${tidied} ` : `${tidied}${pause}`;
}

function tidy(words: string): string {
  return words.replace(/\s+/g, " ").trim();
}

/** How the words' blocks are drawn: how each image loads, and each heading's element. */
type Drawn = { images: ImageLoading; headings: Headings };

/** The element a heading of each Markdown level is drawn as, within one showing of the words. */
type Headings = (level: 1 | 2 | 3) => "h4" | "h5" | "h6";

/**
 * The words' shallowest heading level is an `h4`, the next an `h5` and the last an `h6`, counted
 * within the words, so their outline never skips a level under the `h3` they sit beneath, as an
 * Entry's day is in the Journal: words that open with `##` have no `h5` straight under it. A
 * Message's words are counted as an Entry's are. Each keeps the look of its Markdown level.
 */
function headingsIn(blocks: MarkdownBlock[]): Headings {
  const levels = new Set<number>();
  const visit = (shown: MarkdownBlock) => {
    if (shown.kind === "heading") levels.add(shown.level);
    if (shown.kind === "quote") shown.children.forEach(visit);
    if (shown.kind === "list") shown.items.flat().forEach(visit);
  };
  blocks.forEach(visit);
  const used = [...levels].sort((a, b) => a - b);
  const elements = ["h4", "h5", "h6"] as const;
  return (level) => elements[used.indexOf(level)] ?? "h6";
}

/** What a block holds, each image in it loading as the words' images do. */
function inlines(all: MarkdownInline[], images: ImageLoading): JSX.Element[] {
  return all.map((shown) => inline(shown, images));
}

function block(shown: MarkdownBlock, drawn: Drawn): JSX.Element {
  const { images } = drawn;
  switch (shown.kind) {
    case "paragraph":
      return <p dir="auto">{inlines(shown.children, images)}</p>;
    case "heading":
      // Under the day's heading, its element by the levels the words use; its look by its own.
      return (
        <Dynamic
          component={drawn.headings(shown.level)}
          class={`heading-${shown.level}`}
          dir="auto"
        >
          {inlines(shown.children, images)}
        </Dynamic>
      );
    case "quote":
      return (
        <blockquote dir={directionOf(blockText(shown))}>
          {shown.children.map((child) => block(child, drawn))}
        </blockquote>
      );
    case "list": {
      const items = shown.items.map((item) => (
        <li dir={directionOf(item.map(blockText).join(" "))}>
          {item.map((child) => block(child, drawn))}
        </li>
      ));
      const dir = directionOf(blockText(shown));
      return shown.ordered ? (
        <ol start={shown.start} dir={dir}>
          {items}
        </ol>
      ) : (
        <ul dir={dir}>{items}</ul>
      );
    }
    case "code_block":
      // It scrolls sideways and never wraps, so it is reached by keyboard to be scrolled, and
      // named, so what is reached there is told. Code stays left to right, in a list or a quote
      // in Arabic too.
      return (
        // biome-ignore lint/a11y/useSemanticElements: the block is its own region, as only a pre keeps its spaces and lines.
        <pre tabindex="0" role="region" aria-label="Code" ref={showCut} dir="ltr">
          <code>{shown.text}</code>
        </pre>
      );
    case "table":
      // A table wider than its column scrolls sideways inside the Entry, by keyboard too. Its
      // columns run in the direction of its first letter; code stays left to right.
      return (
        <section
          class="table-scroll"
          tabindex="0"
          aria-label="Table"
          ref={showCut}
          dir={directionOf(blockText(shown))}
        >
          <table>
            <thead>
              <tr>
                {shown.head.map((cell, column) => (
                  <th class={aligned(shown.align[column])}>{inlines(cell, images)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.rows.map((row) => (
                <tr>
                  {row.map((cell, column) => (
                    <td class={cellClass(shown.align[column], cell)}>{inlines(cell, images)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      );
    case "typed":
      return (
        <p class="typed" dir="auto">
          {shown.text}
        </p>
      );
  }
}

/** A cell's column aligned as typed, by a class, since the words never set a style. */
function aligned(align: Alignment | undefined): string | undefined {
  return align ? `align-${align}` : undefined;
}

/** A body cell's classes: its column's alignment, and `figure` when it holds one. */
function cellClass(align: Alignment | undefined, cell: MarkdownInline[]): string | undefined {
  return [aligned(align), isFigure(cell) ? "figure" : null].filter(Boolean).join(" ") || undefined;
}

/** The names of the months, whole or short, and a time's AM and PM: the only words a figure holds. */
const FIGURE_WORDS =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|[ap]\.?m)\b\.?/gi;

/**
 * Whether a table's cell holds a figure: a number, an amount or a date, short, with digits and no
 * letters but a month's or a time's, as "$1,500.00", "12%", "3 Dec 2026" or "4:00 PM". A figure
 * split over two lines misreads, so it keeps to one while the words round it wrap.
 */
function isFigure(cell: MarkdownInline[]): boolean {
  const text = plainText(cell).trim();
  return text.length <= 40 && /\d/.test(text) && !/\p{L}/u.test(text.replace(FIGURE_WORDS, ""));
}

/**
 * What a block says, as plain text: a list, an item of one, a quote or a table takes the direction
 * of its first letter, as `dir="auto"` would were the blocks in it not each given their own, which hides
 * them from it. A code block says nothing here: it is always left to right, so as `dir="auto"` skips
 * what sets its own direction, its letters never set the direction of the block round it.
 */
function blockText(shown: MarkdownBlock): string {
  switch (shown.kind) {
    case "paragraph":
    case "heading":
      return plainText(shown.children);
    case "quote":
      return shown.children.map(blockText).join(" ");
    case "list":
      return shown.items.flat().map(blockText).join(" ");
    case "code_block":
      return "";
    case "typed":
      return shown.text;
    case "table":
      return [...shown.head, ...shown.rows.flat()].map(plainText).join(" ");
  }
}

/** What a cell's inlines say, as plain text. */
function plainText(all: MarkdownInline[]): string {
  return all
    .map((shown) => {
      switch (shown.kind) {
        case "text":
        case "code":
          return shown.text;
        case "image":
          return shown.description;
        case "break":
          return " ";
        default:
          return plainText(shown.children);
      }
    })
    .join("");
}

function inline(shown: MarkdownInline, images: ImageLoading): JSX.Element {
  switch (shown.kind) {
    case "text":
      return shown.text;
    case "break":
      return <br />;
    case "emphasis":
      return <em>{inlines(shown.children, images)}</em>;
    case "strong":
      return <strong>{inlines(shown.children, images)}</strong>;
    case "code":
      return <code class="code-span">{shown.text}</code>;
    case "link":
      // It opens in a new tab and sends no referrer.
      return (
        <a href={shown.href} target="_blank" rel="noreferrer">
          {inlines(shown.children, images)}
        </a>
      );
    case "image":
      return <Image src={shown.src} description={shown.description} loading={images} />;
  }
}

/**
 * An image, by its address (section 8.4): loaded, with no frame, or one line, its icon and its
 * description, saying "Show image" while it waits for a tap, or that it did not load, with its
 * address as a link. A tap loads it for this showing and is not remembered. One that never loads,
 * as in a Message, is its description with nothing to tap.
 */
function Image(props: { src: string; description: string; loading: ImageLoading }) {
  const description = props.description || "An image";
  const [state, setState] = createSignal<"waiting" | "shown" | "failed">(
    props.loading === "by_itself" ? "shown" : "waiting",
  );
  return (
    <Switch>
      <Match when={state() === "shown"}>
        {/* Its host learns when it was shown, and not from which page. */}
        <img
          class="words-image-loaded"
          src={props.src}
          alt={description}
          referrerpolicy="no-referrer"
          onError={() => setState("failed")}
        />
      </Match>
      <Match when={state() === "failed"}>
        <ImageLine icon={ImageOffIcon} description={description}>
          <span>did not load</span>
          <a href={props.src} target="_blank" rel="noreferrer">
            {props.src.replace(/^https:\/\//i, "")}
          </a>
        </ImageLine>
      </Match>
      <Match when={state() === "waiting"}>
        <ImageLine icon={ImageIcon} description={description}>
          {props.loading === "on_tap" && (
            <button
              type="button"
              class="words-image-show"
              aria-label={`Show image ${description}`}
              onClick={() => setState("shown")}
            >
              Show image
            </button>
          )}
        </ImageLine>
      </Match>
    </Switch>
  );
}

/** An image as one line: its icon in the muted colour, its description, then what follows. */
function ImageLine(props: { icon: LucideIcon; description: string; children?: JSX.Element }) {
  return (
    <span class="words-image" data-testid="image-line">
      <props.icon size={18} aria-hidden="true" />
      <span class="words-image-description">{props.description}</span>
      {props.children}
    </span>
  );
}
