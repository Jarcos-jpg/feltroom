import { requireAccount, requireAppRequest, AccountError } from "../../../lib/account";
import { env } from "cloudflare:workers";
import { settlement, type Game, type Player, total } from "../../../lib/game";
export const dynamic = "force-dynamic";
const validCode = /^[A-F0-9]{16}$/;
const headers = { "Cache-Control": "private, no-store" };
const reply = (data: unknown, status=200) => Response.json(data, {status,headers});
class Problem extends Error { constructor(message: string, public status=400){super(message);} }
async function identity(req: Request) {
  return (await requireAccount(req)).id;
}
function clean(s: unknown,max=48){ if(typeof s !== "string" || !s.trim() || s.trim().length>max) throw new Problem("Enter a name of up to "+max+" characters.");return s.trim(); }
function tableName(value: unknown, id: string) {
  if (value != null && typeof value !== "string") throw new Problem("Enter a valid table name.");
  if (typeof value === "string" && value.trim()) return clean(value);
  const date = new Date().toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
  return "Poker · " + date + " · " + id.slice(-4);
}
function cash(n: unknown,signed=false){if(typeof n!=="number"||!Number.isSafeInteger(n)||Math.abs(n)>100000000000||(!signed && n<0))throw new Problem("Enter a valid rupee amount.");return n;}
type Row = {state: string; revision: number; seat?:string; history_hidden?:number};
const view = (row:Row):Game => ({...JSON.parse(row.state),revision:row.revision,me:row.seat??"",historyHidden:row.history_hidden===1});
function error(e:unknown){return (e instanceof Problem || e instanceof AccountError)?reply({error:e.message},e.status):reply({error:"The table could not be loaded. Please try again."},500);}
export async function GET(req:Request) {try{
  const db=env.DB!, actor=await identity(req), id=new URL(req.url).searchParams.get("table");
  if(!id){const r=await db.prepare("SELECT t.state,t.revision,m.seat,m.history_hidden FROM members m JOIN game_tables t ON m.game=t.id WHERE m.actor=?").bind(actor).all<Row>();return reply({tables:r.results.map(view)});}
  const r=await db.prepare("SELECT t.state,t.revision,m.seat,m.history_hidden FROM game_tables t LEFT JOIN members m ON m.game=t.id AND m.actor=? WHERE t.id=?").bind(actor,id).first<Row>();
  if(!r)throw new Problem("We couldn’t find that table. Check the invite code.",404);
  const g=view(r);return reply(r.seat?{game:g}:{invite:{name:g.name,id:g.id,closed:!!g.closed}});
}catch(e){return error(e);}}
export async function POST(req:Request){try{
  requireAppRequest(req);
  const account=await requireAccount(req), actor=account.id, b=await req.json() as {id:string;action:string;player:string;name:string;mode:string;revision:number;playerId:string;amount:number;entry:string;kind:string;index:number;paid:boolean;count:number}, db=env.DB!;
  if(b.action==="clearHistory"){
    await db.prepare("UPDATE members SET history_hidden=1 WHERE actor=? AND game IN (SELECT id FROM game_tables WHERE json_extract(state,'$.closed') IS NOT NULL)").bind(actor).run();
    return reply({ok:true});
  }
  const id=String(b.id??"");if(!validCode.test(id))throw new Problem("Invalid table code.");
  const row=await db.prepare("SELECT t.state,t.revision,m.seat,m.history_hidden FROM game_tables t LEFT JOIN members m ON m.game=t.id AND m.actor=? WHERE t.id=?").bind(actor,id).first<Row>();
  const person=():Player=>({id:crypto.randomUUID(),name:clean(account.displayName,24),username:account.username,entries:[],chips:null});
  if(b.action==="create"){
    if(row){if(row.seat)return reply({game:view(row)});throw new Problem("That code is taken. Try creating the table again.",409);}
    const p=person(),g={id,name:tableName(b.name,id),mode:b.mode==="banker"?"banker":"end",created:Date.now(),closed:null,host:p.id,players:[p],transfers:[]};
    await db.batch([db.prepare("INSERT INTO game_tables(id,state) VALUES(?,?)").bind(id,JSON.stringify(g)),db.prepare("INSERT INTO members(actor,game,seat) VALUES(?,?,?)").bind(actor,id,p.id)]);
    return reply({game:{...g,me:p.id,revision:1}});
  }
  if(!row)throw new Problem("Table not found.",404);
  const g:Game=JSON.parse(row.state),me=row.seat, host=me===g.host;
  if(b.action==="join"){
    if(me){if(g.players.find(p=>p.id===me)?.removed)throw new Problem("You have been removed from this table.",403);return reply({game:view(row)});}
    if(g.closed)throw new Problem("This table has already closed.");
    if(g.players.length>=40)throw new Problem("This table is full.");
    const p=person();
    g.players.push(p);
    const result=await db.batch([db.prepare("UPDATE game_tables SET state=?,revision=revision+1 WHERE id=? AND revision=?").bind(JSON.stringify(g),id,row.revision),db.prepare("INSERT INTO members(actor,game,seat) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM game_tables t,json_each(t.state,'$.players') p WHERE t.id=? AND json_extract(p.value,'$.id')=?)").bind(actor,id,p.id,id,p.id)]);
    if(!result[0].meta.changes)throw new Problem("Another player just joined. Try again.",409);
    return reply({game:{...g,me:p.id,revision:row.revision+1}});
  }
  if(!me)throw new Problem("Join the table first.",403);
  if(b.action==="deleteHistory"){
    if(!g.closed)throw new Problem("Only completed tables can be removed from history.");
    await db.prepare("UPDATE members SET history_hidden=1 WHERE actor=? AND game=?").bind(actor,id).run();
    return reply({ok:true});
  }
  if(g.players.find(p=>p.id===me)?.removed)throw new Problem("This seat is read-only after removal. Contact the host.",403);
  if(b.revision!==row.revision)throw new Problem("The ledger changed. Check the latest entries and try again.",409);
  if(g.closed && b.action!=="paid")throw new Problem("This table is closed.");
  const p=g.players.find(x=>x.id===b.playerId);
  if(["buy","quick","edit","result"].includes(b.action)&&(!p||(!host&&p.id!==me)))throw new Problem("You can only update your own seat.",403);
  switch(b.action){
    case "addPlayer": {
      if(!host)throw new Problem("Only the host can add a player manually.",403);
      if(g.players.length>=40)throw new Problem("This table is full.");
      const name=clean(b.player,24);
      if(g.players.some(p=>p.name.toLowerCase()===name.toLowerCase()))throw new Problem("That name is already at this table. Add an initial to distinguish them.");
      g.players.push({id:crypto.randomUUID(),name,manual:true,entries:[],chips:null});
      break;
    }
    case "setBuyIn": {
      if (!host) throw new Problem("Only the host can set the buy-in amount.", 403);
      const amount = cash(b.amount);
      if (!amount) throw new Problem("Buy-in must be greater than zero.");
      g.buyIn = amount;
      break;
    }
    case "quick": {
      if (p!.removed) throw new Problem("This player has been removed.");
      if (![1, 2, 3].includes(b.count)) throw new Problem("Choose 1, 2 or 3 buy-ins.");
      if (!g.buyIn) throw new Problem("Ask the host to set the buy-in amount first.");
      for (let i = 0; i < b.count; i++) {
        p!.entries.push({id: crypto.randomUUID(), amount: g.buyIn, at: Date.now()});
      }
      p!.chips = null;
      break;
    }
    case "kick": {
      if (!host) throw new Problem("Only the host can remove players.", 403);
      if (!p || p.id === g.host) throw new Problem("Choose a player other than the host.");
      p.removed = true;
      if (!p.entries.length) p.chips = 0;
      break;
    }
    case "buy": {if(p!.removed)throw new Problem("This player has been removed.");const n=cash(b.amount);if(!n)throw new Problem("Buy-in must be greater than zero.");p!.entries.push({id:crypto.randomUUID(),amount:n,at:Date.now()});p!.chips=null;break;}
    case "edit": {if(!host)throw new Problem("Only the host can correct buy-ins.",403);const entry=p!.entries.find(e=>e.id===b.entry);if(!entry)throw new Problem("Buy-in not found.");entry.amount=cash(b.amount);p!.chips=null;break;}
    case "result": {const chips=b.kind==="net"?total(p!)+cash(b.amount,true):cash(b.amount);if(chips<0)throw new Problem("The loss cannot exceed total buy-ins.");p!.chips=chips;break;}
    case "close": {if(!host)throw new Problem("Only the host can close the table.",403);try{g.transfers=settlement(g);}catch(e){throw new Problem((e as Error).message);}g.closed=Date.now();break;}
    case "paid": {const t=g.transfers[b.index];if(!g.closed||!t||(!host&&t.from!==me&&t.to!==me))throw new Problem("Only the host or a person in this transfer can update it.",403);t.paid=b.paid===true;break;}
    default:throw new Problem("Unknown action.");
  }
  const result=await db.prepare("UPDATE game_tables SET state=?,revision=revision+1 WHERE id=? AND revision=?").bind(JSON.stringify(g),id,row.revision).run();
  if(!result.meta.changes)throw new Problem("The ledger changed. Check it and try again.",409);
  return reply({game:{...g,me,revision:row.revision+1}});
}catch(e){return error(e);}}
