// The version of the game, worked out from the git history, so nobody has to keep a number up to date.
// Every commit on main after BASE is a release. A merged pull request is one commit there, and counts as the
// biggest change inside it:
//   "feat: ..." or "Add ..."                  1.4.2 -> 1.5.0
//   "feat!: ..." or BREAKING CHANGE in the text  1.4.2 -> 2.0.0
//   "fix: ..." and everything else            1.4.2 -> 1.4.3
//
// next.config.ts builds it into the web app. .github/workflows/release.yml tags it:
//   node version.mjs         prints the version
//   node version.mjs notes   prints what changed since the last tag

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The commit that is 1.0.0. */
const BASE = process.env.VERSION_BASE || "b46fd97419ca86cb805bea42c274ad2e46f54478";
/** How many releases "What's new" goes back. */
const SHOWN = 15;

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }).trim();

/** Vercel only downloads the last few commits; counting needs them all. */
function fetchHistory() {
  if (git("rev-parse", "--is-shallow-repository") !== "true") return;
  const { VERCEL_GIT_REPO_OWNER: owner, VERCEL_GIT_REPO_SLUG: slug } = process.env;
  const from = owner && slug ? `https://github.com/${owner}/${slug}.git` : "origin";
  git("fetch", "--quiet", "--no-tags", "--unshallow", from, git("rev-parse", "HEAD"));
}

function commits(...range) {
  const out = git("log", "--format=%H%x1f%P%x1f%cs%x1f%s%x1f%b%x1e", ...range);
  return out
    .split("\x1e")
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [hash, parents, date, subject, body = ""] = c.split("\x1f");
      return { hash, merge: parents.includes(" "), date, subject, body };
    });
}

/** What a commit message says about the change. `kind` is null when players wouldn't notice it. */
export function readMessage(subject, body = "") {
  const typed = /^(\w+)(?:\([^)]*\))?(!)?:\s*(.+)$/.exec(subject);
  const type = typed?.[1].toLowerCase();
  const kind =
    type === "feat" || (!typed && /^(add|new)\b/i.test(subject)) ? "new" : type === "fix" || (!typed && /^fix\b/i.test(subject)) ? "fix" : null;
  const breaking = !!typed?.[2] || /^BREAKING[ -]CHANGE:/m.test(body);
  const text = typed ? typed[3] : subject;
  return { bump: breaking ? 2 : kind === "new" ? 1 : 0, kind, text: text[0].toUpperCase() + text.slice(1) };
}

/** Every release since BASE, oldest first. */
function releases() {
  git("merge-base", "--is-ancestor", BASE, "HEAD");
  let [major, minor, patch] = [1, 0, 0];
  return commits("--first-parent", "--reverse", `${BASE}..HEAD`).map((c) => {
    const inside = c.merge ? commits("--no-merges", "--reverse", `${c.hash}^1..${c.hash}`) : [c];
    const changes = inside.map((i) => readMessage(i.subject, i.body));
    const bump = Math.max(0, ...changes.map((i) => i.bump));
    if (bump === 2) [major, minor, patch] = [major + 1, 0, 0];
    else if (bump === 1) [minor, patch] = [minor + 1, 0];
    else patch += 1;
    return { version: `${major}.${minor}.${patch}`, hash: c.hash, date: c.date, changes };
  });
}

/** For the web app. A build never fails over this: without the history, the version is the commit's hash. */
export function readVersion() {
  const preview = process.env.VERCEL_ENV === "preview" ? "-preview" : "";
  try {
    fetchHistory();
    const all = releases();
    const news = all
      .map(({ version, date, changes }) => ({
        version,
        date,
        changes: changes.filter((c) => c.kind).map(({ kind, text }) => ({ kind, text })),
      }))
      .filter((r) => r.changes.length)
      .slice(-SHOWN)
      .reverse();
    return { version: (all.at(-1)?.version ?? "1.0.0") + preview, news };
  } catch {
    console.warn("version.mjs: couldn't read the git history, using the commit's hash as the version.");
    return { version: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || "dev", news: [] };
  }
}

function notes() {
  let from = BASE;
  try {
    from = git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD^");
  } catch {
    // Nothing tagged yet.
  }
  const fresh = new Set(commits("--first-parent", `${from}..HEAD`).map((c) => c.hash));
  const changes = releases().filter((r) => fresh.has(r.hash)).flatMap((r) => r.changes);
  const list = (title, kind) => {
    const found = changes.filter((c) => c.kind === kind);
    return found.length ? [`### ${title}`, ...found.map((c) => `- ${c.text}`), ""] : [];
  };
  return [...list("New", "new"), ...list("Fixed", "fix"), ...list("Other changes", null)].join("\n") || "First version.";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(process.argv[2] === "notes" ? notes() : (releases().at(-1)?.version ?? "1.0.0"));
}
