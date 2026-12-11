/**
 * `egm_reviewer` — the Goldfish reviewer tool for OpenCode.
 *
 * This is the OpenCode equivalent of the `egm_reviewer` tool that the DeepSeek
 * Harness adapter (`egm-dsh`) registers. The contract is deliberately identical
 * so that project instructions written for one host work on the other:
 *
 *   - two parameters, `description` and `prompt`, both strings and both required;
 *   - the prompt carries the eight-line EGM envelope (`Persona:`, `Mode:`,
 *     `ProjectRoot:`, `TargetFile:`, `SemanticTarget:`, `LineRange:`,
 *     `TargetStandard:`, `GoldfishContext:`);
 *   - the child reads the paths itself and sees none of the parent conversation.
 *
 * Reviewers are single-use. The session is created fresh for every call and is
 * never resumed.
 */
import type { Context } from "./types.ts"

/** Personas this tool knows by short name. Kept in sync with `AGENTS` in assets.ts. */
const PERSONA_ALIASES: Readonly<Record<string, string>> = {
  "zoom-out": "egm-zoom-out",
  "zoom_out": "egm-zoom-out",
  "design": "egm-design",
  "design-critic": "egm-design",
  "design_critic": "egm-design",
  "comprehension": "egm-comprehension",
  "implementation-readiness": "egm-implementation-readiness",
  "implementation_readiness": "egm-implementation-readiness",
  "codebase-details": "egm-codebase-details",
  "codebase_details": "egm-codebase-details",
  "structural": "egm-structural",
  "style": "egm-style",
  "inventive-catalyst": "egm-inventive-catalyst",
  "inventive_catalyst": "egm-inventive-catalyst",
  "synthesizer": "egm-synthesizer",
  "bootstrap-orchestrator": "egm-bootstrap-orchestrator",
  "bootstrap_orchestrator": "egm-bootstrap-orchestrator",
  "goldfish-explorer": "egm-goldfish-explorer",
  "goldfish_explorer": "egm-goldfish-explorer",
}

/** Refusal text when a caller tries to reuse a reviewer, mirroring egm-dsh. */
export const REUSE_DENIED =
  "EGM Goldfish reviewers are single-use: do not message or resume a reviewer. " +
  "Start a fresh egm_reviewer with the full prompt instead."

const DESCRIPTION =
  "Start a fresh-context, read-only Goldfish reviewer for an Elephant-Goldfish Model design review. " +
  "The child runs as a read-only EGM persona: it can read and list files but cannot write, edit, run commands, " +
  "ask the user, read this conversation, or delegate. " +
  "Name the persona and every input path in `prompt`; the child reads them itself and sees none of this conversation. " +
  "Use this tool only for EGM reviewer activations, never for general delegation."

const INPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    description: {
      type: "string",
      description:
        "Short label for this reviewer activation, such as the reviewer role and the document under review.",
    },
    prompt: {
      type: "string",
      description:
        "The complete reviewer prompt: the envelope, including `Persona: <absolute path>` and " +
        "`TargetFile: <absolute path>`, plus every input path the fresh child needs. " +
        "The child reads them itself and sees none of this conversation.",
    },
    persona: {
      type: "string",
      description:
        "Optional persona short name (`design`, `zoom-out`, `implementation-readiness`, ...). " +
        "When present it overrides the `Persona:` line for selecting the agent; the prompt still " +
        "needs the full envelope so the child knows what to read.",
    },
  },
  required: ["description", "prompt"],
} as const

/** Result type returned by the reviewer tool. */
export interface ReviewerResult {
  /** The review report content, or an error message when the review failed. */
  content: string
  /** Whether the review completed successfully. */
  ok: boolean
  /** Metadata about the reviewer session. */
  metadata?: {
    persona: string
    sessionID: string
    reportLength?: number
    error?: string
  }
}

/**
 * Resolve which registered persona agent should run a review.
 */
export function resolvePersona(prompt: string, explicit?: string): string | undefined {
  if (explicit !== undefined && explicit.trim() !== "") {
    const key = explicit.trim().toLowerCase()
    const alias = PERSONA_ALIASES[key]
    if (alias !== undefined) return alias
    if (key.startsWith("egm-")) return key
  }

  const line = /^\s*Persona:\s*(.+)$/mu.exec(prompt)
  if (line === null) return undefined

  const value = line[1].trim()
  const file = /([A-Za-z0-9_-]+)\.md$/u.exec(value.replaceAll("\\", "/"))
  if (file === null) return undefined

  const stem = file[1].toLowerCase()
  return PERSONA_ALIASES[stem] ?? (stem.startsWith("egm-") ? stem : `egm-${stem.replaceAll("_", "-")}`)
}

/** Collect the assistant text of a finished child session. */
function assistantText(messages: readonly unknown[]): string {
  const parts: string[] = []
  for (const raw of messages) {
    const message = raw as { type?: string; content?: Array<{ type?: string; text?: string }> }
    if (message.type !== "assistant" || message.content === undefined) continue
    for (const block of message.content) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
        const text = block.text.trim()
        const isInterrupted = /(aborted|interrupted|timed out)/iu.test(text)
        if (!isInterrupted) {
          parts.push(block.text)
        }
      }
    }
  }
  return parts.join("\n\n").trim()
}

/**
 * Register `egm_reviewer` on the tool domain.
 */
export function registerReviewerTool(
  context: Pick<Context, "tool" | "session">,
  knownPersonas: readonly string[],
): void {
  void context.tool.transform((editor) => {
    editor.add({
      name: "egm_reviewer",
      description: DESCRIPTION,
      input: INPUT_SCHEMA as never,
      async execute(input: { description: string; prompt: string; persona?: string }): Promise<ReviewerResult> {
        const prompt = typeof input?.prompt === "string" ? input.prompt.trim() : ""
        if (prompt === "") {
          return {
            content: "egm_reviewer error: requires a non-empty prompt",
            ok: false,
            metadata: { persona: input.persona ?? "unknown", sessionID: "none", error: "empty_prompt" },
          }
        }

        const persona = resolvePersona(prompt, input.persona)
        if (persona === undefined) {
          return {
            content:
              "egm_reviewer error: could not determine persona. Add a `Persona: <absolute path>` line " +
              "to the prompt or pass `persona` explicitly. Valid personas: " +
              knownPersonas.join(", "),
            ok: false,
            metadata: { persona: "unknown", sessionID: "none", error: "unknown_persona" },
          }
        }
        if (!knownPersonas.includes(persona)) {
          return {
            content: `egm_reviewer error: unknown persona "${persona}". Known personas: ${knownPersonas.join(", ")}.`,
            ok: false,
            metadata: { persona, sessionID: "none", error: "persona_not_registered" },
          }
        }

        const label =
          typeof input.description === "string" && input.description.trim() !== ""
          ? input.description.trim()
          : "EGM Goldfish reviewer"

        let sessionID: string | undefined
        try {
          const session = await context.session.create({
            title: label,
            agent: persona,
          })

          const id = (session as { id?: string }).id
          if (typeof id !== "string") {
            return {
              content: "egm_reviewer error: the host did not return a session id for the reviewer",
              ok: false,
              metadata: { persona, sessionID: "none", error: "no_session_id" },
            }
          }
          sessionID = id

          await context.session.prompt({ sessionID, text: prompt })
          
          if (typeof context.session.wait === "function") {
            await context.session.wait({ sessionID })
          }
        } catch (err: unknown) {
          const error = err instanceof Error ? err : new Error(String(err))
          return {
            content: `egm_reviewer error: session failed - ${error.message}`,
            ok: false,
            metadata: { persona, sessionID: sessionID ?? "none", error: error.message },
          }
        }

        if (sessionID === undefined) {
          return {
            content: "egm_reviewer error: internal state error - sessionID not assigned",
            ok: false,
            metadata: { persona, sessionID: "none", error: "internal_state_error" },
          }
        }

        let messages: unknown[]
        try {
          messages = await context.session.context({ sessionID })
        } catch (err: unknown) {
          const error = err instanceof Error ? err : new Error(String(err))
          return {
            content: `egm_reviewer error: could not retrieve session context - ${error.message}`,
            ok: false,
            metadata: { persona, sessionID, error: error.message },
          }
        }

        const report = assistantText(messages)
        if (report === "") {
          return {
            content: `egm_reviewer error: reviewer ${sessionID} finished without an assistant message. An empty review is not a clean review; start a fresh reviewer.`,
            ok: false,
            metadata: { persona, sessionID, error: "empty_report" },
          }
        }

        return {
          content: report,
          ok: true,
          metadata: { persona, sessionID, reportLength: report.length },
        }
      },
    })
  })
}
