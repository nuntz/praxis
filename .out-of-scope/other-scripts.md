# Words in scripts written without spaces or right to left

Praxis keeps an Entry's words exactly as typed, in any script. It does nothing more for scripts that a Latin-script layout and words index don't serve:

- **Chinese and Japanese**, which are written without spaces. The words index's tokenizer (`unicode61`) takes a run of such characters between punctuation as one word, so search by words can't find a word inside it.
- **Arabic, Hebrew and other scripts written right to left.** The screen is laid out left to right, and nothing on it takes the direction of the words it shows.

## Why this is out of scope

The person writes in neither, and there is no plan to support other languages in Praxis: the interface is in English, with no translation layer (`PRODUCT.md`). The code built for right-to-left words, an element made anew to take each word's direction and a block's direction found from its first letter, cost care on every screen that shows the person's words. A test of it guarded nothing the person uses.

What stays is generic: words are kept and backed up exactly as typed, invisible marks and all, and the Conversation's composer leaves to an input method the Return that confirms its choice, as IBus's emoji picker uses it.

To revisit this, start from the person writing in one of these scripts. For Chinese and Japanese, triage found that SQLite's `trigram` tokenizer doesn't help, since it can't find a two-character word such as 厨房. Words cut by `Intl.Segmenter`, or overlapping pairs of characters, in a column the words index reads would work. Either one is a Context step, and changes ADR 0023 and SPEC 9.4.

## Prior requests

- #201: "Words inside Chinese or Japanese written without spaces are found by words"
- #202: "Text the person typed takes its own direction across the screen"
