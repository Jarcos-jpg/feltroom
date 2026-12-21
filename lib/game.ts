export type Entry = { id: string; amount: number; at: number };
export type Player = { id: string; name: string; manual?: boolean; username?: string; removed?: boolean; entries: Entry[]; chips: number | null };
export type Transfer = { from: string; to: string; amount: number; paid: boolean };
export type Game = { historyHidden?: boolean; id: string; name: string; buyIn?: number; mode: "end" | "banker"; created: number; closed: number | null; host: string; players: Player[]; transfers: Transfer[]; revision: number; me: string };
export const total = (p: Player) => p.entries.reduce((a, e) => a + e.amount, 0);
export const pot = (g: Game) => g.players.reduce((a, p) => a + total(p), 0);
export const money = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export function settlement(g: Game): Transfer[] {
  if (g.players.some(p => p.chips === null)) throw Error("Every player must enter a final result.");
  const difference = g.players.reduce((a, p) => a + p.chips!, 0) - pot(g);
  if (difference) throw Error("Final chips are " + money(Math.abs(difference)) + (difference > 0 ? " over" : " short of") + " total buy-ins.");
  if (g.mode === "banker") return g.players.filter(p => p.id !== g.host && p.chips! > 0).map(p => ({ from: g.host, to: p.id, amount: p.chips!, paid: false }));
  const balances = g.players.map(p => ({ id: p.id, net: p.chips! - total(p) }));
  const owe = balances.filter(p => p.net < 0).sort((a,b) => a.net-b.net);
  const win = balances.filter(p => p.net > 0).sort((a,b) => b.net-a.net);
  const transfers: Transfer[] = [];
  let i = 0, j = 0;
  while (i < owe.length && j < win.length) {
    const amount = Math.min(-owe[i].net, win[j].net);
    transfers.push({ from: owe[i].id, to: win[j].id, amount, paid: false });
    owe[i].net += amount; win[j].net -= amount;
    if (!owe[i].net) i++;
    if (!win[j].net) j++;
  }
  return transfers;
}

export function lifetimeStats(games: Game[]) {
  let buyIns = 0;
  let profitLoss = 0;
  for (const game of games) {
    if (game.historyHidden) continue;
    const player = game.players.find(player => player.id === game.me);
    if (!player) continue;
    const paidIn = total(player);
    buyIns += paidIn;
    if (game.closed && player.chips !== null) {
      profitLoss += player.chips - paidIn;
    }
  }
  return { buyIns, profitLoss };
}
