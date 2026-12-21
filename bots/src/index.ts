import type { BotDefinition } from "@chartlab/contract";
import { emaCross } from "./emaCross.js";
import { heidi1st } from "./heidi1st.js";
import { tightBox } from "./tightBox.js";
import { weeklyBos } from "./weeklyBos.js";
import { pullback5 } from "./pullback5.js";

/** Every bot the app can run. Add new bots here. */
export const bots: BotDefinition[] = [pullback5, heidi1st, tightBox, weeklyBos, emaCross].map((b) => b as unknown as BotDefinition);
