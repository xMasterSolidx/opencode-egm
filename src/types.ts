/**
 * The plugin's setup context, derived from the package's own entry point.
 *
 * `@opencode/plugin` exports `Plugin` as a namespace, so there is no exported
 * `Context` name to import. Deriving it keeps this file honest when the host
 * changes the context shape: a breaking change fails the typecheck here instead
 * of drifting silently.
 */
import type { Plugin } from "@opencode/plugin"

export type Context = Parameters<Plugin.Plugin["setup"]>[0]
