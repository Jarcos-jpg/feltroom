import { env } from "cloudflare:workers";
import { requireAccount, requireAppRequest, AccountError, throttle } from "../../../lib/account";
import type { Game } from "../../../lib/game";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
function fail(e:unknown){return e instanceof AccountError?reply({error:e.message},e.status):reply({error:"Could not update friends. Please try again."},500);}
export async function GET(req:Request){try{
 const user=await requireAccount(req),db=env.DB!;
 const friends=await db.prepare("SELECT u.id,u.username,u.display_name AS name,f.status,f.requester FROM friendships f JOIN accounts u ON u.id=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE f.a=? OR f.b=? ORDER BY u.display_name").bind(user.id,user.id,user.id).all();
 const invites=await db.prepare("SELECT i.sender,i.game,u.display_name AS name,json_extract(t.state,'$.name') AS tableName FROM table_invites i JOIN accounts u ON u.id=i.sender JOIN game_tables t ON t.id=i.game WHERE i.recipient=? AND i.dismissed=0 AND json_extract(t.state,'$.closed') IS NULL AND NOT EXISTS(SELECT 1 FROM members m WHERE m.actor=? AND m.game=i.game) ORDER BY i.created DESC").bind(user.id,user.id).all();
 return reply({friends:friends.results,invites:invites.results});
}catch(e){return fail(e);}}
export async function POST(req:Request){try{
 requireAppRequest(req);const user=await requireAccount(req),db=env.DB!;
 const b=await req.json() as {action:string;username?:string;friendId?:string;gameId?:string;sender?:string};
 if(b.action==="dismiss"){
   await db.prepare("UPDATE table_invites SET dismissed=1 WHERE recipient=? AND sender=? AND game=?").bind(user.id,String(b.sender||""),String(b.gameId||"")).run();return reply({ok:true});
 }
 let other=String(b.friendId||"");
 if(b.action==="request"){
   await throttle("friends:"+user.id,30,3600000);
   const username=String(b.username||"").trim().replace(/^@/,"").toLowerCase();
   const found=await db.prepare("SELECT id FROM accounts WHERE username=?").bind(username).first<{id:string}>();
   if(!found)throw new AccountError("No player found with that username.",404);other=found.id;
 }
 if(!other||other===user.id)throw new AccountError("Choose another player.");
 const [a,c]=[user.id,other].sort();
 const friendship=await db.prepare("SELECT requester,status FROM friendships WHERE a=? AND b=?").bind(a,c).first<{requester:string;status:string}>();
 if(b.action==="request"){
   if(friendship)throw new AccountError(friendship.status==="accepted"?"You are already friends.":"A friend request is already waiting.");
   await db.prepare("INSERT OR IGNORE INTO friendships(a,b,requester,status,created) VALUES(?,?,?,'pending',?)").bind(a,c,user.id,Date.now()).run();
 }else if(b.action==="accept"){
   if(!friendship||friendship.requester===user.id)throw new AccountError("No incoming request from this player.",403);
   await db.prepare("UPDATE friendships SET status='accepted' WHERE a=? AND b=?").bind(a,c).run();
 }else if(b.action==="remove"){
   await db.batch([db.prepare("DELETE FROM friendships WHERE a=? AND b=?").bind(a,c),db.prepare("DELETE FROM table_invites WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)").bind(a,c,c,a)]);
 }else if(b.action==="invite"){
   if(friendship?.status!=="accepted")throw new AccountError("Accept the friend request before inviting.",403);
   await throttle("invites:"+user.id,60,3600000);
   const row=await db.prepare("SELECT t.state,m.seat FROM game_tables t JOIN members m ON m.game=t.id WHERE t.id=? AND m.actor=?").bind(String(b.gameId||""),user.id).first<{state:string;seat:string}>();
   if(!row)throw new AccountError("Join this table before inviting friends.",403);
   const game:Game=JSON.parse(row.state);
   if(game.closed||game.players.find(p=>p.id===row.seat)?.removed)throw new AccountError("This table is not open for your invitations.");
   if(game.players.length>=40)throw new AccountError("This table is full.");
   const member=await db.prepare("SELECT seat FROM members WHERE actor=? AND game=?").bind(other,game.id).first();
   if(member)throw new AccountError("This friend already has a seat at this table.");
   await db.prepare("INSERT INTO table_invites(sender,recipient,game,created,dismissed) VALUES(?,?,?,?,0) ON CONFLICT(sender,recipient,game) DO NOTHING").bind(user.id,other,game.id,Date.now()).run();
 }else throw new AccountError("Unknown action.");
 return reply({ok:true});
}catch(e){return fail(e);}}
