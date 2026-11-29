import { Plugin } from "@opencode/plugin"

import { AGENTS, SKILLS, findEgmRoot } from "./assets.ts"
import { registerAgents } from "./agents.ts"
import { registerCommands, registeredCommandNames } from "./commands.ts"
import { registerReviewerTool } from "./reviewer.ts"
import { registerSkills } from "./skills.ts"

export default Plugin.define({
  id: "opencode-egm",
  async setup(ctx) {
    const root = findEgmRoot()

    await ctx.skill.transform((editor) => {
      registerSkills(editor, root)
    })

    await ctx.agent.transform((editor) => {
      registerAgents(editor, root)
    })

    await ctx.command.transform((editor) => {
      registerCommands(editor, ctx, root)
    })

    registerReviewerTool(ctx, AGENTS.map((agent) => agent.id))

    console.log(
      `[opencode-egm] registered ${SKILLS.length} EGM skills, ${AGENTS.length} personas, ${registeredCommandNames().length} commands and egm_reviewer.`,
    )
  },
})
