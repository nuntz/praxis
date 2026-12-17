/**
 * A count as the Device's locale writes it (section 8.11, "Dates and numbers follow the Device's
 * locale"): the one formatter every count on the screen goes through, a heading's, a badge's and
 * what a search finds alike, so none is written another way.
 */
export const countFormat = new Intl.NumberFormat();
