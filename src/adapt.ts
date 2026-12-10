import { bundlePath, parseFrontmatter, toPosix } from "./assets.ts"

const PERSONAS = [
  ["egm-zoom-out", "zoom_out.md"],
  ["egm-comprehension", "comprehension.md"],
  ["egm-design", "design_critic.md"],
  ["egm-structural", "structural.md"],
  ["egm-style", "style.md"],
  ["egm-implementation-readiness", "implementation_readiness.md"],
  ["egm-codebase-details", "codebase_details.md"],
  ["egm-inventive-catalyst", "inventive_catalyst.md"],
  ["egm-synthesizer", "synthesizer.md"],
  ["egm-bootstrap-orchestrator", "bootstrap_orchestrator.md"],
  ["egm-goldfish-explorer", "goldfish_explorer.md"],
] as const

function skillPreamble(root: string, skillDirectory: string): string {
  return [
    "> **OpenCode V2 adapter (`opencode-egm`).** Bundle root: `" + root + "`.",
    ">",
    "> - **Subagents:** spawn each Goldfish with `task` and `subagent_type` set to",
    ">   a persona registered by this plugin, or with the `egm_reviewer` tool and the",
    ">   EGM envelope in `prompt`. Personas: `egm-zoom-out`, `egm-design`,",
    ">   `egm-comprehension`, `egm-implementation-readiness`,",
    ">   `egm-codebase-details`, `egm-inventive-catalyst`, `egm-structural`,",
    ">   `egm-style`,",
    ">   `egm-synthesizer`, `egm-bootstrap-orchestrator`, or",
    ">   `egm-goldfish-explorer`. If a named type is rejected, use",
    '>   `subagent_type: "general"` and tell the child to read the absolute persona path',
    ">   under `" + root + "/agents/` first. A `task` call starts a fresh child session.",
    ">   Pass only the task, target, line range, standards, and explicitly selected",
    ">   context. Never paste this conversation or the parent's reasoning.",
    ">   OpenCode V2 allows subagents to spawn further subagents when granted",
    ">   `subagent` permission AND `experimental.subagent_depth` > 1: the",
    ">   synthesizer and bootstrap orchestrator have permission. Reviewer",
    ">   personas do not, so they stay read-only leaves.",
    ">   The synthesizer can spawn reviewers itself (it has `subagent` permission)",
    ">   and compile their reports, or you can spawn reviewers first and pass their",
    ">   reports in its prompt. Either way, it writes the consolidated artifact.",
    "> - **Question gates:** use the `question` tool for every gate, including",
    ">   open-ended input. The tool blocks until the user answers and returns the",
    ">   answer, so continue the workflow in the same turn after it returns. Never",
    ">   ask a gate in plain chat and stop, and never end the turn to wait for a",
    ">   reply. Send exactly one question (`questions` has one entry), set",
    ">   `multiple: false`, and use action-oriented option labels. Always provide",
    ">   at least one option; the UI adds a free-form answer field for paths and",
    ">   constraints. The `question` call must be the only tool call in that turn.",
    ">   The JSON blocks below describe the intended interaction; translate",
    '>   `is_multi_select` to `multiple` and turn each string option into `{ "label": "..." }`.',
    "> - **Artifacts:** write briefs, drafts, and reports to the user's working directory.",
    ">   If the user's prompt or `AGENTS.md` contains `EGM artifact directory: <path>`,",
    ">   write there instead and create the directory. Do not dump large artifacts into chat.",
    "> - **Tools:** `read`, `grep`, `glob`, `write`, `edit`, `bash`, `task`, `question`.",
    ">   Do not call tool names from other agent hosts. Use `task` for subagents",
    ">   and `question` for gates.",
    "> - **Paths:** all bundle paths below are absolute. Resolve `references/...` against",
    ">   this skill's directory, `" + skillDirectory + "`.",
  ].join("\n")
}

function delegationBlock(root: string, skillId: string): string {
  const lines = [
    "## Delegation (OpenCode)",
    "",
    "Each Goldfish runs in a fresh child session with no conversation history.",
    "Spawn every reviewer with `task` and `subagent_type` set to a persona",
    "registered by this plugin. OpenCode V2 allows subagents to spawn further",
    "subagents when granted `subagent` permission AND when",
    "`experimental.subagent_depth` is > 1 in `opencode.jsonc`: the synthesizer",
    "and bootstrap orchestrator have permission. Reviewer personas do not.",
    "The persona files are under `" + root + "/agents/`.",
    "",
  ]

  for (const [id, file] of PERSONAS) {
    lines.push("- `" + id + "` (`" + file + "`)")
  }

  lines.push(
    "",
    'If `task` rejects a named type, call `task` with `subagent_type: "general"` and',
    'put the absolute persona path in the prompt: "Read `' +
      root +
      "/agents/<file>.md`",
    "first, then perform the task below.\" Pass the original task prompt verbatim",
    "otherwise.",
    "",
    "Wait for each child to finish. A launched child is not a completed review.",
    "",
    "The `egm-synthesizer` can spawn reviewers itself (it has `subagent`",
    "permission) and compile their reports, or you can spawn reviewers first and",
    "pass their reports in its prompt. Either way, it writes the consolidated",
    "artifact.",
    "",
  )

  if (skillId === "egm-bootstrap") {
    lines.push(
      "The `egm-bootstrap-orchestrator` can spawn scouts itself (it has",
      "`subagent` permission); use it for large trees, or run steps inline for",
      "small ones.",
    )
  } else {
    lines.push(
      "If `task` is unavailable, stop and tell the user that a review in the same",
      "context is not a Goldfish review.",
    )
  }

  return lines.join("\n")
}

const OPENCODE_HARNESS_NOTE = [
  "This skill runs in OpenCode V2 through the `opencode-egm` adapter. Read",
  "[OpenCode integration](" + "{{ROOT}}/docs/opencode.md) when you need the exact",
  "tool mapping. The bundle root is `{{ROOT}}`; all `agents/`, `resources/`, and",
  "`docs/` paths below are absolute.",
].join("\n")

const BOOTSTRAP_SCOUT = [
  "1.  **Scout Setup (`egm-goldfish-explorer`)**: Use the pre-registered read-only",
  "    `egm-goldfish-explorer` subagent. Call `task` with",
  '    `subagent_type: "egm-goldfish-explorer"` and give it the directory to scan.',
  "    It returns the JSON object with `interface`, `invariants`, and",
  "    `side_effects`. If that type is unavailable, use `general` and give it the",
  "    scout instructions from `{{ROOT}}/docs/opencode.md`.",
].join("\n")

function replacePaths(text: string, root: string, skillDirectory: string): string {
  const base = toPosix(root)
  const skillDir = toPosix(skillDirectory)
  let result = text

  // Collapse the upstream relative links that point outside a skill directory.
  // These must run before the bare-token rewrite below, otherwise the leftover
  // "../" segments survive and the token pass produces duplicated roots.
  result = result.replaceAll("../../../docs/codex.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../docs/codex.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../../docs/claude.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../docs/claude.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../../docs/harnesses.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../docs/harnesses.md", base + "/docs/opencode.md")
  result = result.replaceAll("../../resources/", base + "/resources/")
  result = result.replaceAll("../../agents/", base + "/agents/")
  // Replace markdown links to sibling skills: [text](../egm-xxx/SKILL.md)
  result = result.replace(/\[([^\]]+)\]\(\.\.\/egm-([a-z0-9-]+)\/SKILL\.md\)/g, "[$1](" + base + "/skills/egm-$2/SKILL.md)")
  // Also handle bare relative paths (for text that isn't a link)
  result = result.replace(/\.\.\/egm-([a-z0-9-]+)\/SKILL\.md/g, base + "/skills/egm-$1/SKILL.md")

  // The Claude placeholder resolves to the bundle root. Run it after the
  // relative links so the resulting root is not rewritten a second time.
  result = result.replaceAll("${CLAUDE_PLUGIN_ROOT}", base)

  // Drop harness-specific asides that name another host's install mechanics.
  result = result.replace(/ \(Claude Code: `[^`]*`; pathless `<SKILL>`: `[^`]*`\)/g, "")
  result = result.replace(
    /When running in Codex or ChatGPT Work, first read \[Codex integration\]\([^)]*\)\.\nIn Claude Code or Cowork, read `[^`]*` first\.\n?/,
    "",
  )

  // Bare bundle tokens. The lookbehind keeps already-resolved absolute paths
  // (`<root>/agents/`, `<root>/resources/`) from being prefixed twice.
  result = result.replace(/(?<![\w/.\-])agents\//g, base + "/agents/")
  result = result.replace(/(?<![\w/.\-])resources\//g, base + "/resources/")
  result = result.replace(/\[harnesses\.md\]/g, "[OpenCode integration]")

  // Replace agent path references in backticks, parens, or quotes.
  // Pattern: `agents/<name>.md` or (agents/<name>.md) or `agents/<name>.md`
  result = result.replace(/`agents\/([a-z_-]+\.md)`/g, "`" + base + "/agents/$1`")
  result = result.replace(/\(agents\/([a-z_-]+\.md)\)/g, "(" + base + "/agents/$1)")
  result = result.replace(/`agents\/([a-z_-]+)`/g, "`" + base + "/agents/$1.md`")
  result = result.replace(/\(references\//g, "(" + skillDir + "/references/")
  result = result.replace(/`references\//g, "`" + skillDir + "/references/")

  return result
}

/**
 * Rewrite harness-specific wording to OpenCode mechanics.
 *
 * The upstream text is written for any host and names Antigravity, Claude Code,
 * Codex, or "your harness's subagent tool". This pass is the single place those
 * phrases become OpenCode's `task` tool, `write`/`edit` tools, and configured
 * artifact directory, so the vendored files stay byte-identical on disk.
 */
function adaptHarnessWording(text: string): string {
  let result = text

  // Tool-name parentheticals that enumerate other hosts.
  result = result.replace(
    /your harness's subagent tool \(Antigravity: `invoke_subagent`; Claude Code: `Agent`; Codex: `spawn_agent`\)/g,
    "OpenCode's `task` tool",
  )
  result = result.replace(
    /harness's subagent tool \(`invoke_subagent`, `Agent`, or `spawn_agent`\)/g,
    "`task` tool",
  )
  result = result.replace(
    /If host harness exposes no\s+fresh-context subagent tool\s+\(`invoke_subagent`, `Agent`, or `spawn_agent`\),/g,
    "If OpenCode exposes no\n    fresh-context `task` tool,",
  )
  result = result.replace(
    /If harness exposes no\s+fresh-context subagent tool,/g,
    "If OpenCode exposes no\n    fresh-context `task` tool,",
  )
  result = result.replace(
    /Spawn subagent via your harness's\s+subagent tool \(\s*\)/g,
    "Spawn the subagent with OpenCode's `task` tool",
  )
  result = result.replace(
    /Spawn subagent via your harness's\s+subagent tool/i,
    "Spawn the subagent with OpenCode's `task` tool",
  )

  // Artifact directory phrasing.
  result = result.replace(
    /\(or your harness's\s+artifact\s+directory, if it has one\)/g,
    "(or the configured EGM artifact directory, if one is set)",
  )
  result = result.replace(
    /or your harness's\s+artifact\s+directory/g,
    "or the configured EGM artifact directory",
  )
  result = result.replace(
    /your harness's\s+artifact\s+directory, if it has one/g,
    "the configured EGM artifact directory, if one is set",
  )
  result = result.replace(
    /\(or harness artifact\s+directory\)/g,
    "(or the configured EGM artifact directory)",
  )
  result = result.replace(
    /or harness artifact\s+directory/g,
    "or the configured EGM artifact directory",
  )
  result = result.replace(
    /your harness's\s+artifact\s+directory/g,
    "the configured EGM artifact directory",
  )

  // File-writing tool.
  result = result.replace(/your\s+harness's file-writing tool/g, "your `write` / `edit` tools")

  // Inline delegation fallback that enumerates other hosts' subagent names.
  result = result.replace(
    /spawn fresh-context subagents \(`invoke_subagent` \/ `Agent` \/ `spawn_agent`\)/g,
    "spawn fresh-context subagents with `task`",
  )
  result = result.replace(/or run scout steps inline if no subagent tool exists/g, "or run scout steps inline if no `task` tool exists")
  result = result.replace(/if no subagent tool exists/g, "if no `task` tool exists")
  result = result.replace(/if no subagent tool exists, stop and tell the user that a review in the same context is not a Goldfish review/g,
    "if no `task` tool exists, stop and tell the user that a review in the same context is not a Goldfish review")

  // Remaining generic host references.
  result = result.replace(/if your harness cannot nest subagents/gi, "if OpenCode's `task` cannot nest subagents")
  result = result.replace(/where your harness registers named subagents/gi, "where OpenCode registers named subagents")
  result = result.replace(/If your harness has no subagent tool/gi, "If OpenCode has no `task` tool")
  result = result.replace(/your harness's subagent tool/gi, "OpenCode's `task` tool")
  result = result.replace(/harness's subagent tool/gi, "`task` tool")
  result = result.replace(/host harness/gi, "OpenCode")
  result = result.replace(/harness's artifact/gi, "configured EGM artifact")
  result = result.replace(/harness artifact/gi, "configured EGM artifact")
  result = result.replace(/your harness/gi, "OpenCode")
  result = result.replace(/harness-specific names from other hosts/g, "tool names from other agent hosts")

  return result
}

function insertAfterTitle(markdown: string, block: string): string {
  const lines = markdown.split(/\r?\n/)
  const title = lines.findIndex((line) => /^#\s+/.test(line))

  if (title === -1) return block + "\n\n" + markdown

  lines.splice(title + 1, 0, "", block)
  return lines.join("\n")
}

function adaptQuestionGates(text: string): string {
  let result = text

  // egm-review intake: missing TargetFile.
  result = result.replace(
    /1\. \*\*`TargetFile`\*\*: If missing, explain in plain chat that the design\s+document path is required to analyze its structure and semantic split, ask\s+for the path, and end your turn\./,
    "1. **`TargetFile`**: If missing, ask for the path with the `question` tool:\n" +
      "   offer the most likely design file as the first option and let the user\n" +
      "   type any path in the free-form answer field. Continue the workflow in\n" +
      "   the same turn after it returns.",
  )

  // egm-review intake: missing GoldfishContext.
  result = result.replace(
    /2\. \*\*`GoldfishContext`\*\*: Once `TargetFile` is known, if `GoldfishContext`\s+is missing, explain in plain chat that baseline context files are optional\s+\(workspace-internal linked files are added automatically; other links and\s+URLs require approval\), ask if they wish to provide additional context\s+files \(do NOT use a structured question tool for open-ended file paths\),\s+and end your turn\./,
    "2. **`GoldfishContext`**: Once `TargetFile` is known, if `GoldfishContext` is\n" +
      "   missing, ask with the `question` tool. Offer \"No additional context\" and\n" +
      "   \"Use the files linked in the document\" as options; the user can type\n" +
      "   paths in the free-form answer field. Mention that workspace-internal\n" +
      "   links are added automatically and that outside links and URLs need\n" +
      "   approval. Continue after it returns.",
  )

  // egm-review / egm-review-loop: outside links and URLs.
  result = result.replace(
    /\* If any link resolves outside the working directory or is a URL, list\s+those links in plain chat, ask which to include, and end your turn\s+\(if unattended\/headless, leave them all out and continue\)\./,
    "* If any link resolves outside the working directory or is a URL, list\n" +
      "  those links, then ask which to include with the `question` tool: offer\n" +
      "  \"Include none\" plus one option per link, and let the user type others in\n" +
      "  the free-form field (if unattended/headless, leave them all out and\n" +
      "  continue).",
  )

  // egm-review: URL saving failure.
  result = result.replace(
    /\* Because some reviewers cannot open URLs, save the raw page of each URL\s+in `GoldfishContext` as a new file in the working \(or harness artifact\)\s+directory and pass its absolute path instead\. If saving fails, ask the user\s+for a local copy and end your turn \(if unattended\/headless, leave it out,\s+tell the user, and continue\)\./,
    "* Because some reviewers cannot open URLs, save the raw page of each URL in\n" +
      "  `GoldfishContext` as a new file in the working (or harness artifact)\n" +
      "  directory and pass its absolute path instead. If saving fails, ask for a\n" +
      "  local copy with the `question` tool; offer \"Skip this URL\" as an option\n" +
      "  and a free-form field for the path (if unattended/headless, leave it out,\n" +
      "  tell the user, and continue).",
  )

  // egm-review-loop: URL saving failure.
  result = result.replace(
    /ask the user for a local copy and end your turn; if no one can answer,\s+as in a headless run, leave it out, tell the user, and keep going\./,
    "ask for a local copy with the `question` tool, offering \"Skip this URL\"\n" +
      "    plus a free-form field for the path; if no one can answer, as in a\n" +
      "    headless run, leave it out, tell the user, and keep going.",
  )

  // egm-bootstrap: safety gate and drift gate wording.
  result = result.replace(
    /request user approval\s+\(via structured single-select question tool if available,\s+or plain chat\)\s+before proceeding with full-tree execution or spawning workers\./,
    "request user approval with the `question` tool\n    before proceeding with full-tree execution or spawning workers.",
  )
  result = result.replace(
    /`options`: `\["\(Recommended\) Yes, run drift report on modified contracts", "No, skip drift review"\]`/,
    '`options`: `["Yes, run drift report on modified contracts", "No, skip drift review"]`',
  )

  // egm-draft: empty write-in guard.
  result = result.replace(
    /Prompt in chat: `"Please specify the adjustments or additions\s+needed for \[Section Name\] \(either via inline comments on design_draft\.md\s+or here in chat\) so I can revise the draft\."` and yield active execution\s+to wait for user clarification in chat\./,
    'Ask with the `question` tool: `"Please specify the adjustments or\n' +
      '        additions needed for [Section Name] (either via inline comments on\n' +
      '        design_draft.md or in the free-form answer field) so I can revise\n' +
      '        the draft."` Continue after it returns.',
  )

  // egm-draft: missing context file intake.
  result = result.replace(
    /\*   \*\*Priority 3: Interactive Chat Prompt\*\*: If neither file exists, prompt\s+the user in chat for the feature's problem statement, goals, and\s+technical context, or suggest that the user start the `egm-brainstorm`\s+skill with the host's command form \(for example `\/egm-brainstorm`\s+in Claude Code and agy CLI, or the skill picker in Codex\)\./,
    "*   **Priority 3: Interactive Intake**: If neither file exists, ask with the\n" +
      "        `question` tool for the feature's problem statement, goals, and\n" +
      "        technical context, or suggest starting `/egm-brainstorm`. Continue\n" +
      "        after it returns.",
  )

  // egm-draft: author resolution.
  result = result.replace(
    /Otherwise use `git config user\.name`, then `GIT_AUTHOR_NAME`\. If neither is\s+set, prompt the user in chat\. Record it in the document header\./,
    "Otherwise use `git config user.name`, then `GIT_AUTHOR_NAME`. If neither is\n" +
      "    set, ask with the `question` tool. Record it in the document header.",
  )

  // egm-draft: custom design directory.
  result = result.replace(
    /`<DESIGN_DIR>` to supplied path\. If empty write-in, prompt in chat:\s+`"Please specify the custom target directory path where you would like\s+to save the design document\."` and yield active execution\./,
    '`<DESIGN_DIR>` to supplied path. If the write-in is empty, ask with the\n' +
      '        `question` tool: `"Please specify the custom target directory path\n' +
      '        where you would like to save the design document."` Continue after\n' +
      "        it returns.",
  )

  // egm-brainstorm / egm-draft: cross-skill handoff wording that names other hosts.
  result = result.replace(
    /with the host's\s+command form\s*\(for\s*example\s*(`\/egm[-:a-z]*[^`]*`)\s*in\s*Claude\s*Code\s*and\s*agy\s*CLI,\s*or\s*the\s*skill\s*picker\s*in\s*Codex\)/g,
    (match, command: string) =>
      "with `" + command.replace(/`/g, "").replaceAll("egm:egm-", "egm-") + "`",
  )

  // egm-draft: Codex-specific link advice.
  result = result.replace(
    /\(e\.g\., `\[([^\]]+)\]\(([^)]+)\)` in Codex\)/g,
    "(e.g., `[$1]($2)`)",
  )

  // egm-brainstorm: leftover comma after the rewritten handoff.
  result = result.replace(
    /skill with (`\/egm-draft`), noting that it automatically/,
    "skill with $1, noting that it automatically",
  )

  // egm-brainstorm: author fallback.
  result = result.replace(
    /then `GIT_AUTHOR_NAME`; if neither is set, ask in chat\./,
    "then `GIT_AUTHOR_NAME`; if neither is set, ask with the `question` tool.",
  )

  // Brainstorm's open-ended clarification loop.
  result = result.replace(
    /through open-ended plain-text questions across\s+multiple chat turns until/,
    "through open-ended questions using the `question` tool, one question per\n" +
      "    turn, until",
  )

  result = result.replace(
    /open-ended clarifying questions across multiple chat turns/g,
    "open-ended questions using the `question` tool, one per turn",
  )

  result = result.replace(
    /You are\s+\*\*STRICTLY FORBIDDEN\*\* from using structured question tools \(`question`\)\s+or supplying pre-canned multiple-choice candidate answers during open-ended\s+questioning\./,
    "Use the `question` tool for each open-ended question. Provide one\n" +
      "    plausible option and let the user type their own answer in the\n" +
      "    free-form field; do not end the turn to wait for a chat reply.",
  )

  result = result.replace(
    /Do NOT use structured question tools \(`question`\) and do NOT\s+provide candidate multiple-choice options during problem exploration\. Ask\s+open-ended questions directly in chat:/,
    "Use the `question` tool for each open-ended question. Provide one\n" +
      "    plausible option and let the user type their own answer in the\n" +
      "    free-form field; do not end the turn to wait for a chat reply. Ask:",
  )

  // Normalize the remaining "structured question tool ... or plain chat" variants.
  result = result.replace(
    /using a structured question tool such as\s+`question`\s+with([\s\S]*?)if your harness has\s+one, or plain chat\)/g,
    "using the `question` tool with$1)",
  )
  result = result.replace(
    /using a structured question tool such\s+as `question`\s+with([\s\S]*?), or plain chat\)/g,
    "using the `question` tool with$1)",
  )
  result = result.replace(
    /using a structured question tool such as\s+`question` if your harness has one, or plain chat/g,
    "using the `question` tool",
  )
  result = result.replace(
    /using a structured question tool, if your harness has one, or plain chat/g,
    "using the `question` tool",
  )
  result = result.replace(
    /\(structured question tools\s+such as `question`, if your harness has one, or plain chat\)/g,
    "(the `question` tool)",
  )
  result = result.replace(/, or\s+plain chat\)/g, ")")
  result = result.replace(
    /using a structured\s+question tool such as\s+`question`\s+with/g,
    "using the `question` tool with",
  )
  result = result.replace(
    /using a structured\s+question tool such as\s+`question`/g,
    "using the `question` tool",
  )
  result = result.replace(/or plain\s+chat/g, "or the `question` tool")
  result = result.replace(/plain\s+chat/g, "the `question` tool")
  result = result.replace(/and end your turn\./g, "using the `question` tool.")
  result = result.replace(
    /using the `question` tool if your harness has one, or the `question` tool/g,
    "using the `question` tool",
  )
  result = result.replace(/`is_multi_select: false`\s+\)/g, "`is_multi_select: false`)")

  return result
}

export function adaptSkillContent(skillId: string, raw: string, root: string): string {
  const { body } = parseFrontmatter(raw)
  const skillDirectory = bundlePath(root, "skills", skillId)
  const posixRoot = toPosix(root)
  const posixSkillDirectory = toPosix(skillDirectory)

  let text = replacePaths(body, posixRoot, posixSkillDirectory)

  text = text.replace(
    /When running in Codex or ChatGPT Work[\s\S]*?In Claude Code or Cowork[^\n]*\n/,
    OPENCODE_HARNESS_NOTE.replaceAll("{{ROOT}}", posixRoot) + "\n",
  )

  text = text.replace(
    /## Delegation\r?\n[\s\S]*?(?=\r?\n## )/,
    delegationBlock(posixRoot, skillId) + "\n",
  )

  text = text.replaceAll("ask_question", "question")
  text = adaptQuestionGates(text)
  text = text.replaceAll("/egm:egm-", "/egm-")
  text = adaptHarnessWording(text)

  if (skillId === "egm-bootstrap") {
    text = text.replace(
      /1\.\s+\*\*Scout Setup \(`goldfish-explorer`\)\*\*[\s\S]*?(?=2\.\s+\*\*Post-Order Traversal)/,
      BOOTSTRAP_SCOUT + "\n",
    )
  }

  text = text.replaceAll("{{ROOT}}", posixRoot)
  text = text.replace(/(?<!egm-)goldfish-explorer/g, "egm-goldfish-explorer")
  text = text.replace(/\ba egm-goldfish-explorer/g, "an egm-goldfish-explorer")

  return insertAfterTitle(text.trimStart(), skillPreamble(posixRoot, posixSkillDirectory)) + "\n"
}

function agentNote(root: string, id: string, role: string): string {
  const lines = [
    "> **OpenCode V2 adapter (`opencode-egm`).** Bundle root: `" + root + "`.",
    "> You are the `" + id + "` subagent. You run in a fresh child session with no",
    "> parent conversation history. Use absolute paths. `read` and `glob` are",
    "> available. `grep` is denied on purpose: it does not honour the `read` rules",
    "> and could expose `.env` files, so use `read` to inspect files.",
  ]

  if (role === "reviewer") {
    lines.push(
      "> You are strictly read-only: do not call `write`, `edit`, `bash`, or `task`.",
      "> Do not modify the workspace. Report findings only. If you cannot read your",
      "> persona, target, or a required standard, stop and report the missing file;",
      "> an incomplete read is not a clean review.",
    )
  } else if (role === "synthesizer") {
    lines.push(
      "> You CAN spawn reviewers: this agent has `subagent` permission for all",
      "> EGM personas. Use the `task` tool with `subagent_type` set to a persona id",
      "> and collect their reports. Compile them into the consolidated report and",
      "> `write` it. Do not run `bash` or edit source files. Require a status",
      "> (`completed` or `not run`) for every requested reviewer.",
    )
  } else if (role === "bootstrap") {
    lines.push(
      "> You CAN spawn scouts: this agent has `subagent` permission for EGM",
      "> personas. Use `task` with `subagent_type: \"egm-goldfish-explorer\"` for",
      "> scouts, plus `read`, `glob`, `write`, `edit`, and `bash`.",
      "> Keep writes limited to documentation files. Do not commit to version",
      "> control or modify source code.",
    )
  } else {
    lines.push(
      "> You are strictly read-only: do not call `write`, `edit`, `bash`, or `task`.",
      "> Return the JSON object exactly as specified.",
    )
  }

  return lines.join("\n")
}

export function adaptAgentContent(
  spec: { id: string; role: "reviewer" | "synthesizer" | "bootstrap" | "explorer" },
  raw: string,
  root: string,
): string {
  const { body } = parseFrontmatter(raw)
  const posixRoot = toPosix(root)
  const text = replacePaths(body, posixRoot, posixRoot)

  return insertAfterTitle(
    text
      .replaceAll("your harness's subagent tool", "OpenCode's `task` tool")
      .trimStart(),
    agentNote(posixRoot, spec.id, spec.role),
  ) + "\n"
}

export function normalizeRoot(root: string): string {
  return toPosix(root)
}
