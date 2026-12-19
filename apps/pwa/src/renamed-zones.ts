/**
 * The time zones some browsers list by a former name, each with its current one: what the screen
 * cannot read from the browser, which keeps to the name it knows. Chromium's list is named by
 * Unicode's CLDR, which never changes a zone's first name and gives the IANA database's current one
 * beside it, as `iana`, in `common/bcp47/timezone.xml`. These are that file's every such pair (read
 * 2026-12-19) but America/Coral_Harbour with America/Atikokan: there the IANA database has two
 * cities, the one merged into the other's zone, and not one renamed. Its merged cities are no part
 * of this list, so it is never made from the database's links, which hold both alike.
 */
export const RENAMED_ZONES: ReadonlyMap<string, string> = new Map([
  ["Africa/Asmera", "Africa/Asmara"],
  ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
  ["America/Catamarca", "America/Argentina/Catamarca"],
  ["America/Cordoba", "America/Argentina/Cordoba"],
  ["America/Godthab", "America/Nuuk"],
  ["America/Indianapolis", "America/Indiana/Indianapolis"],
  ["America/Jujuy", "America/Argentina/Jujuy"],
  ["America/Louisville", "America/Kentucky/Louisville"],
  ["America/Mendoza", "America/Argentina/Mendoza"],
  ["Asia/Calcutta", "Asia/Kolkata"],
  ["Asia/Katmandu", "Asia/Kathmandu"],
  ["Asia/Rangoon", "Asia/Yangon"],
  ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
  ["Atlantic/Faeroe", "Atlantic/Faroe"],
  ["Europe/Kiev", "Europe/Kyiv"],
  ["Pacific/Enderbury", "Pacific/Kanton"],
  ["Pacific/Ponape", "Pacific/Pohnpei"],
  ["Pacific/Truk", "Pacific/Chuuk"],
]);
