/**
 * @murshid/core: domain modules. Import a module through its subpath, e.g.
 * `@murshid/core/frameworks`; this root entry re-exports the cross-cutting pieces.
 */
export * from "./errors";
export * from "./context";
export { config, type Config } from "./config";
export { logger, createLogger } from "./logger";
