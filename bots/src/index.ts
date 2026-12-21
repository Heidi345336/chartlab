import type { BotDefinition } from "@chartlab/contract";
import { emaCross } from "./emaCross.js";
import { heidi1st } from "./heidi1st.js";
import { tightBox } from "./tightBox.js";
import { weeklyBos } from "./weeklyBos.js";

/** Every bot the app can run. Add new bots here. */
export const bots: BotDefinition[] = [heidi1st, tightBox, weeklyBos, emaCross].map((b) => b as unknown as BotDefinition);
