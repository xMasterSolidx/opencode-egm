import assert from "node:assert/strict"

import { AGENTS, SKILLS, findEgmRoot, loadAgent, loadSkill } from "../src/assets.ts"
import { adaptAgentContent, adaptSkillContent } from "../src/adapt.ts"

const root = findEgmRoot()
console.log("root:", root)

assert.equal(SKILLS.length, 8, "expected eight skills")
assert.ok(
  SKILLS.some((skill) => skill.id === "egm-lite"),
  "egm-lite must be registered",
)
assert.equal(AGENTS.length, 11, "expected eleven personas")

const problems: string[] = []
const contents = new Map<string, string>()

for (const spec of SKILLS) {
  const skill = loadSkill(root, spec)
  const content = adaptSkillContent(spec.id, skill.body, root)
  contents.set(spec.id, content)

  if (!content.includes("OpenCode V2 adapter")) problems.push(`${spec.id}: no adapter preamble`)
  if (!content.includes(root.replaceAll("\\", "/"))) problems.push(`${spec.id}: no absolute root`)
  if (content.includes("ask_question")) problems.push(`${spec.id}: ask_question left`)
  if (content.includes("${CLAUDE_PLUGIN_ROOT}")) problems.push(`${spec.id}: plugin root variable left`)
  if (content.includes("harness's subagent tool")) problems.push(`${spec.id}: harness subagent wording left`)
  if (content.includes("/egm:egm-")) problems.push(`${spec.id}: Claude command form left`)
  if (content.includes("egm-egm-")) problems.push(`${spec.id}: doubled egm prefix`)
  if (content.includes("or plain chat")) problems.push(`${spec.id}: plain chat fallback left`)
  if (content.includes("and end your turn")) problems.push(`${spec.id}: still ends turn at a gate`)
  if (content.includes("../../docs/codex.md")) problems.push(`${spec.id}: codex doc link left`)
  if (content.includes("docs/harnesses.md")) problems.push(`${spec.id}: harnesses link left`)
}

// Per-skill gate report, so a regression names the skill that regressed instead
// of only failing one global assertion. The upstream text is written for hosts
// that may lack a structured question tool, so a surviving plain-chat *fallback*
// is a defect in this adapter's rewriting.
//
// The adapter's own preamble mentions plain chat once, as a prohibition ("never
// ask a gate in plain chat"), which is correct and must not be counted.
const PREAMBLE_PROHIBITION = /ask a gate in plain chat and stop/iu

function countPlainChatFallbacks(text: string): number {
  const withoutPreamble = text.replace(PREAMBLE_PROHIBITION, "")
  return (withoutPreamble.match(/plain\s+chat/giu) ?? []).length
}

{
  const rows: Array<{ skill: string; before: number; after: number }> = []
  for (const spec of SKILLS) {
    const skill = loadSkill(root, spec)
    const before = countPlainChatFallbacks(skill.body)
    const after = countPlainChatFallbacks(contents.get(spec.id) ?? "")
    rows.push({ skill: spec.id, before, after })
    if (after > 0) {
      problems.push(`${spec.id}: ${after} plain-chat gate(s) survived adaptation`)
    }
  }

  // A skill whose upstream text carries gates must actually lose them. If the
  // upstream rewrites its wording this count drops to zero, and the rewriting
  // step needs revisiting instead of silently doing nothing.
  const gatedSkills = rows.filter((row) => row.before > 0)
  if (gatedSkills.length === 0) {
    problems.push("no upstream skill mentions plain chat: the gate rewriting may be dead code")
  }

  if (process.env.EGM_VERBOSE === "1") {
    for (const row of rows) {
      console.log(`gates ${row.skill.padEnd(20)} ${row.before} -> ${row.after}`)
    }
  }
}

for (const spec of AGENTS) {
  const persona = loadAgent(root, spec)
  const content = adaptAgentContent(spec, persona.body, root)
  contents.set(spec.id, content)

  assert.ok(persona.description.length > 0, `${spec.id}: empty description`)
  if (!content.includes("OpenCode V2 adapter")) problems.push(`${spec.id}: persona lacks adapter note`)
  if (content.includes("harness's subagent tool")) problems.push(`${spec.id}: persona harness wording left`)
}

// Reviewer isolation must match the upstream OpenCode adapter: grep is denied
// because it bypasses the read rules, and .env reads are excluded.
const { permissionsFor } = await import("../src/agents.ts")
const reviewerPerms = permissionsFor("reviewer", root)
{
  const grepRule = reviewerPerms.find((r) => r.action === "grep" && r.resource === "*")
  assert.equal(grepRule?.effect, "deny", "reviewer must deny grep (bypasses read rules)")
  const envRule = reviewerPerms.find((r) => r.action === "read" && r.resource === "*.env")
  assert.equal(envRule?.effect, "deny", "reviewer must deny .env reads")
  const external = reviewerPerms.filter((r) => r.action === "external_directory")
  assert.ok(external.length >= 2, "reviewer must scope external_directory")
}

// egm_reviewer must resolve the persona from the EGM envelope, because the
// `Persona:` line is an absolute path to a markdown file, not an agent id.
const { resolvePersona } = await import("../src/reviewer.ts")
{
  const cases: Array<[string, string | undefined, string | undefined]> = [
    ["Persona: C:/x/agents/design_critic.md", undefined, "egm-design"],
    ["Persona: C:/x/agents/zoom_out.md", undefined, "egm-zoom-out"],
    ["Persona: C:/x/agents/implementation_readiness.md", undefined, "egm-implementation-readiness"],
    ["Persona: C:/x/agents/inventive_catalyst.md", undefined, "egm-inventive-catalyst"],
    ["Persona: C:/x/agents/goldfish_explorer.md", undefined, "egm-goldfish-explorer"],
    ["Persona: C:/x/agents/egm-style.md", undefined, "egm-style"],
    ["no envelope", "design", "egm-design"],
    ["no envelope", "implementation_readiness", "egm-implementation-readiness"],
    ["no envelope and no explicit persona", undefined, undefined],
  ]
  for (const [prompt, explicit, expected] of cases) {
    assert.equal(
      resolvePersona(prompt, explicit),
      expected,
      `resolvePersona(${JSON.stringify(prompt)}, ${JSON.stringify(explicit)})`,
    )
  }
  for (const persona of ["egm-design", "egm-zoom-out"]) {
    assert.ok(
      AGENTS.some((agent) => agent.id === persona),
      `resolved persona ${persona} must be a registered agent`,
    )
  }
}

const lite = contents.get("egm-lite") ?? ""
for (const phase of ["checklist", "exec", "review", "goldfish"]) {
  assert.ok(lite.includes(phase), `egm-lite missing phase command: ${phase}`)
}
assert.ok(
  lite.includes("egm_lite_alternatives.md"),
  "egm-lite missing alternatives artifact",
)
assert.ok(lite.includes("egm_lite_checklist.md"), "egm-lite missing checklist artifact")

const review = contents.get("egm-review") ?? ""
assert.ok(
  review.includes("`question` tool"),
  "egm-review does not route gates through the question tool",
)
assert.ok(
  !review.includes("is required to analyze its structure and semantic split, ask"),
  "egm-review intake still asks in plain chat",
)

const brainstorm = contents.get("egm-brainstorm") ?? ""
assert.ok(
  brainstorm.includes("Use the `question` tool for each open-ended question"),
  "brainstorm does not route open-ended questions through the question tool",
)
assert.ok(!brainstorm.includes("directly in chat:"), "brainstorm still asks in chat")

const bootstrap = contents.get("egm-bootstrap") ?? ""
assert.ok(
  bootstrap.includes("egm-goldfish-explorer"),
  "bootstrap does not reference the read-only scout",
)

const outlined = [...contents.entries()].filter(([, text]) =>
  /\bharness\b/iu.test(text),
)
if (outlined.length > 0) problems.push(`remaining harness mentions: ${outlined.map(([id]) => id).join(", ")}`)

if (problems.length > 0) {
  console.error("\nFAIL:")
  for (const problem of problems) console.error(" - " + problem)
  process.exit(1)
}

for (const [id, text] of contents) {
  const preview = text.split(/\r?\n/u).slice(0, 6).join("\n")
  console.log(`\n--- ${id} (${text.length} chars) ---\n${preview}`)
}

console.log("\nOK: all checks passed")
