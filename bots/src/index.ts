import type { BotDefinition } from "@chartlab/contract";
import { emaCross } from "./emaCross.js";

/** Every bot the app can run. Add new bots here. */
export const bots: BotDefinition[] = [emaCross as unknown as BotDefinition];
