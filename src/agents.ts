import { Agent } from "@opencode/plugin"
import type { AgentEditor } from "@opencode/plugin/promise/agent"

import { AGENTS, bundlePath, loadAgent } from "./assets.ts"
import { adaptAgentContent } from "./adapt.ts"
import type { AgentSpec } from "./assets.ts"

type Permission = {
  action: string
  resource: string
  effect: "allow" | "deny" | "ask"
}

/**
 * Tools a Goldfish reviewer may use.
 *
 * `grep` is deliberately absent and explicitly denied: it does not honour the
 * `read` rules, so it could expose `.env` files the read rules exclude. This
 * mirrors the upstream OpenCode adapter (`adapters/opencode/install.py`,
 * `REVIEWERS`), which denies `grep` for the same reason.
 */
const READ_TOOLS: readonly Permission[] = [
  { action: "read", resource: "*", effect: "allow" },
  // Later rules win, so the deny below must come after the read allow.
  { action: "read", resource: "*.env", effect: "deny" },
  { action: "read", resource: "*.env.*", effect: "deny" },
  { action: "read", resource: "*.env.example", effect: "allow" },
  { action: "grep", resource: "*", effect: "deny" },
  { action: "glob", resource: "*", effect: "allow" },
  { action: "list", resource: "*", effect: "allow" },
]

const NESTABLE_AGENTS = [
  "egm-zoom-out",
  "egm-design",
  "egm-comprehension",
  "egm-implementation-readiness",
  "egm-codebase-details",
  "egm-inventive-catalyst",
  "egm-structural",
  "egm-style",
  "egm-synthesizer",
  "egm-bootstrap-orchestrator",
  "egm-goldfish-explorer",
]

export function permissionsFor(role: AgentSpec["role"], root: string): Permission[] {
  const rules: Permission[] = [{ action: "*", resource: "*", effect: "deny" }, ...READ_TOOLS]

  if (role === "synthesizer" || role === "bootstrap") {
    // Allow nested subagent spawning (OpenCode V2: "subagent" action, not "task").
    rules.push({ action: "subagent", resource: "*", effect: "deny" })
    for (const target of NESTABLE_AGENTS) {
      rules.push({ action: "subagent", resource: target, effect: "allow" })
    }
  }

  if (role === "synthesizer") {
    rules.push(
      { action: "write", resource: "*", effect: "allow" },
      { action: "edit", resource: "*", effect: "allow" },
    )
  }

  if (role === "bootstrap") {
    rules.push(
      { action: "write", resource: "*", effect: "allow" },
      { action: "edit", resource: "*", effect: "allow" },
      { action: "bash", resource: "*", effect: "allow" },
    )
  }

  if (role === "reviewer" || role === "explorer") {
    // Keep reviewer reads inside the bundle and the workspace, as upstream does.
    rules.push({ action: "external_directory", resource: "*", effect: "deny" })
    rules.push({ action: "external_directory", resource: root + "/**", effect: "allow" })
  }

  return rules
}

export function registerAgents(editor: AgentEditor, root: string): void {
  for (const spec of AGENTS) {
    const agent = loadAgent(root, spec)
    const system = adaptAgentContent(spec, agent.body, root)

    editor.update(spec.id, (draft) => {
      draft.name = Agent.Name.make(spec.title)
      draft.description = agent.description
      draft.system = system
      draft.mode = "subagent"
      draft.hidden = false
      draft.permissions = permissionsFor(spec.role, root.replaceAll("\\", "/"))
    })
  }
}

export function registeredAgentPaths(root: string): string[] {
  return AGENTS.map((spec) => bundlePath(root, "agents", spec.file))
}
