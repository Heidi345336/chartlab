// The user's own bots, kept in this browser (localStorage) so they are there next visit.
export interface UserBot { id: string; code: string; updated: number }
const KEY = "chartlab.userBots";

export function loadUserBots(): UserBot[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? (v as UserBot[]) : []; } catch { return []; }
}
export function saveUserBots(list: UserBot[]): void { localStorage.setItem(KEY, JSON.stringify(list)); }
