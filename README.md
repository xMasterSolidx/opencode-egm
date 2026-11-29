# opencode-egm

Unofficial OpenCode V2 adapter for Google's
[Elephant-Goldfish Model (EGM)](https://github.com/google/elephant-goldfish-model)
skill pack. It bundles the EGM skills, reviewer personas, and `/egm-*` commands
as one self-contained plugin.

This repository is a fork of
[AzadKshitij/opencode-egm](https://github.com/AzadKshitij/opencode-egm). The
adapter code is the original author's work; this fork re-syncs the vendored EGM
content to upstream `4693375` (`2026-11-26`), adds `egm-lite` and the
`egm-inventive-catalyst` persona, and fixes several text-adaptation bugs that
left upstream host-specific wording in the registered skills.

This is **not** an officially supported Google product.

## Requirements

- OpenCode V2 (latest), with a configured model provider.
- Recommended: allow one level of subagent nesting so the synthesizer and
  bootstrap orchestrator can spawn reviewers and scouts:
  ```jsonc
  {
    "experimental": { "subagent_depth": 2 }
  }
  ```
  Without it, everything still runs, but the primary agent does all spawning.

A full review spawns several subagents. Use a capable model and allow a few
minutes.

## The `egm_reviewer` tool

The plugin registers an `egm_reviewer` tool, the same one project instructions
written for the DeepSeek Harness adapter (`egm-dsh`) expect:

| Parameter | Required | What it is |
| --- | --- | --- |
| `description` | yes | Short label, e.g. the persona and the document under review |
| `prompt` | yes | The full EGM envelope plus every path the child must read |
| `persona` | no | Overrides the persona derived from the `Persona:` line |

The child session starts with **no conversation history** and runs as a
read-only persona: `read`, `glob` and `list` only. `write`, `edit`, `bash`,
`grep`, user questions and delegation are denied by the host, not by
instruction. `grep` is denied on purpose, because it does not honour the `read`
rules and could expose `.env` files.

Verified, not assumed: a reviewer asked to write a file, run `echo` and search
with `grep` was refused all three, and no file appeared on disk.

**How this differs from the DeepSeek Harness adapter.** `egm-dsh` mounts an
`egm-reviewer` agent preset plus a tool guard, so it also covers tools that a
future composition might register. OpenCode has no such mount, so isolation here
comes from the persona's permissions: `*` deny with an explicit allow list. That
is equivalent for the tools that exist today, and it is a narrower guarantee:
a tool registered later is not automatically hidden. When the two disagree, the
permission list wins because it is what the host enforces.

**This tool does not add isolation over `task`.** A `task` call with
`subagent_type: "egm-design"` already starts the same read-only child. What
`egm_reviewer` adds is the `egm-dsh` envelope contract, loud failures on unknown
personas and empty reports, and a transportable shape for project instructions
that already name it.

Reviewers are **single-use**: every call creates a fresh session and nothing is
ever resumed.

If the `Persona:` line points to a file the plugin does not know, the call fails
loudly instead of silently running as the caller. To route the envelope, write:

```text
Persona: C:/Users/<you>/.config/opencode/plugins/opencode-egm/assets/egm/agents/design_critic.md
Mode: REVIEW
ProjectRoot: C:/path/to/project
TargetFile: C:/path/to/project/docs/design_draft.md
SemanticTarget: full file
LineRange: full file
TargetStandard: <none | absolute path to a standard>
GoldfishContext: [<paths the reviewer reads before judging>]
```

## Install

```sh
opencode plugin add opencode-egm
```

Restart OpenCode afterward. From a local checkout, add its absolute path to
`plugins` in `opencode.jsonc` instead.

## Use

The plugin adds eight commands:

| Command | What you pass | What it produces |
| --- | --- | --- |
| `/egm-brainstorm <idea>` | Idea in plain language | `concepts_brief.md` |
| `/egm-lite [task]` | Small task, refactor, bug fix, or spec revision | `egm_lite_checklist.md`, then the reviewed diff |
| `/egm-draft [context file]` | Brief or notes; defaults to `concepts_brief.md` | `design_draft.md` |
| `/egm-review <file> [step]` | Target design file; optional preset or stage | `goldfish_review_report.md` |
| `/egm-review-loop <file>` | Target plus reviewers and standards; asks for anything missing | `goldfish_review_report.md` |
| `/egm-resolve <file>` | Target plus findings; defaults to `goldfish_review_report.md` | Edits to the target file |
| `/egm-bootstrap <path>` | Directory to document | `README.md` files across the tree |
| `/egm-drift-report <dir>` | Directory of designs or READMEs | `YYYY-MM-DD_DRIFT_REPORT.md` |

Paths are relative to the project you opened in OpenCode.

### Typical flow

1. `/egm-brainstorm` turns a rough idea into a reviewed `concepts_brief.md`.
2. `/egm-draft` turns the brief into `design_draft.md`, section by section.
3. `/egm-review` sends fresh-context reviewers at the draft.
4. `/egm-resolve` classifies each finding and applies the fixes you approve.

For a small change, skip the design document and use `/egm-lite`: it runs the
same Elephant/Goldfish split as a four-phase loop (`checklist`, `exec`,
`review`, `goldfish`) on a checklist instead of a formal design.

You can start at any step; `/egm-review` works directly on a design document you
already wrote.

### Examples

```text
/egm-brainstorm Add an offline mode to the mobile app
/egm-draft concepts_brief.md
/egm-review design_draft.md
/egm-review design_draft.md feature_spec Context: src/api/
/egm-review-loop design_draft.md
/egm-resolve design_draft.md
/egm-lite Move retry policy into a shared client
/egm-bootstrap src/
/egm-drift-report docs/designs
```

- `/egm-lite` runs one phase per command. After the critique it waits for
  `checklist`, then `exec`, then `review` or `goldfish`; each phase is a
  separate turn by design. Do not expect it to run end to end in one message.
- `/egm-review` asks for a pipeline preset unless you name one:
  `feature_spec`, `implementation`, `uninterrupted`, or a stage from `5` to `9`.
- `/egm-resolve` works best in the session that produced the draft.
- `/egm-bootstrap` writes documentation only. Pass `target_filename=EGM.md` to
  leave existing READMEs untouched.
- Gates use OpenCode's `question` tool. The agent waits for your answer and
  continues in the same turn; pick an option or type your own answer.

### Artifacts

Artifacts go to the working directory of the project you opened. To choose
another folder, put this in your prompt or `AGENTS.md`:

```text
EGM artifact directory: docs/egm
```

Long outputs are written to files, not pasted into chat.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `/egm-*` commands are missing | Restart OpenCode, then confirm the plugin is listed by `opencode plugin list` or in your `opencode.jsonc`. |
| Commands run but no reviewers appear | Set `experimental.subagent_depth` to `2` and restart. |
| Artifacts land in the wrong folder | Set `EGM artifact directory: <path>` in the prompt or `AGENTS.md`. |

## Documentation

For the full EGM workflow, standards, persona details, and advanced
configuration, see the original project:
https://github.com/google/elephant-goldfish-model

OpenCode-specific details are in
[`assets/egm/docs/opencode.md`](assets/egm/docs/opencode.md).

## License

Apache-2.0. Vendored EGM content remains Copyright 2026 Google LLC and is
distributed under Apache-2.0. See `LICENSE` and `NOTICE`.
