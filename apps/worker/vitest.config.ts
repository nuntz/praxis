import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, ACCESS_EMAIL, ACCESS_TOKEN, AGENT_API_KEY, AGENT_MODEL } =
  process.env;
const {
  PUSH_PUBLIC_KEY,
  PUSH_PRIVATE_KEY,
  PUSH_SUBJECT,
  PUSH_SUBSCRIPTION,
  PUSH_GONE_SUBSCRIPTION,
} = process.env;

// The real Access contract checks the token carries the address it was signed in with, so a
// token given without that address runs nothing, which is said rather than skipped unseen.
if (ACCESS_TOKEN && !ACCESS_EMAIL) {
  throw new Error(
    "ACCESS_TOKEN needs ACCESS_EMAIL beside it: the Google address it was signed in with.",
  );
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Praxis as deployed, with each Context's Agent on a scripted model (test/worker.ts).
      main: "./test/worker.ts",
      // The screen's files from a folder that holds none, as CI runs these tests before the screen
      // is built, so a local run answers as CI's does, whatever build apps/pwa/dist holds.
      miniflare: {
        assets: { directory: "./test/no-screen" },
      },
    }),
  ],
  // Every tool call logs a line, so a passing test's output is left out; a failing one keeps it.
  // The marker check reads the console itself and is unaffected.
  test: {
    setupFiles: ["./test/setup.ts"],
    silent: "passed-only",
    // Each test's outcome and time, kept from the last run, so which timed out under load, and
    // how near the others came, is read afterwards rather than run again for. Kept beside Vitest's
    // own reporters, which are the short one for an agent and CI's annotations on GitHub. A run of
    // one file replaces the whole run's record, and CI's is not kept: it is for a run here.
    reporters: [...configDefaults.reporters, "json"],
    outputFile: { json: ".vitest/last-run.json" },
    // A real Access application, given by hand, to run the key set's contract against as well as
    // the fake (test/access.test.ts). CI gives none.
    provide: {
      realAccess:
        ACCESS_TEAM_DOMAIN && ACCESS_AUD && ACCESS_EMAIL && ACCESS_TOKEN
          ? {
              teamDomain: ACCESS_TEAM_DOMAIN,
              audience: ACCESS_AUD,
              email: ACCESS_EMAIL,
              token: ACCESS_TOKEN,
            }
          : null,
      // The person's own model key, given by hand, to run the model's contract against the real
      // model as well as the scripted one (test/model.test.ts). CI gives none.
      realModel: AGENT_API_KEY ? { key: AGENT_API_KEY, model: AGENT_MODEL ?? "" } : null,
      // A real push service, given by hand: the Deployment's key pair and subject, and a browser's
      // subscription for that key, to run the Web Push sender's contract against
      // (test/push.test.ts). CI gives none.
      realPush:
        PUSH_PUBLIC_KEY && PUSH_PRIVATE_KEY && PUSH_SUBJECT && PUSH_SUBSCRIPTION
          ? {
              publicKey: PUSH_PUBLIC_KEY,
              privateKey: PUSH_PRIVATE_KEY,
              subject: PUSH_SUBJECT,
              subscription: PUSH_SUBSCRIPTION,
              gone: PUSH_GONE_SUBSCRIPTION ?? null,
            }
          : null,
    },
  },
});
