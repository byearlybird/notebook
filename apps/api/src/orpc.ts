import { implement } from "@orpc/server";
import { contract } from "@studio/contract";
import type { Context } from "./context";

/** Input is parsed by the contract before a handler runs, and what a handler returns after it. */
export const os = implement(contract).$context<Context>();
