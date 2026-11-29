import fs from 'fs';
import { Position, moveToUci, MOVE_FLAGS, FLAG_CAPTURE, FLAG_PROMO, FLAG_EP } from '../src/engine/core.mjs';
import { Evaluation, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { Searcher, TranspositionTable } from '../src/engine/search.mjs';

const lines = fs.readFileSync('bench/fens/openings.epd','utf8').split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith('#'));
const entries = lines.slice(0,24).map(l=>{ const m=l.match(/^(.*?\s+\d+\s+\d+)\s+id\s+"([^"]+)"/); return {fen:(m?m[1]:l).trim(), id:m?m[2]:'?'}; });
const ev = new Evaluation(DEFAULT_PARAMS,{mode:DEFAULT_PARAMS.search.evalMode});
function staticRank(fen){
  const pos=Position.fromFEN(fen); const legal=pos.legalMoves();
  const rows=[];
  for(const mv of legal){
    pos.pushRep(); const u=pos.makeMove(mv);
    let s;
    if(pos.legalMoves().length===0){ s = pos.inCheck()?100000:0; }
    else s = -ev.fast(pos);
    pos.unmakeMove(u); pos.popRep();
    rows.push({uci:moveToUci(mv), s});
  }
  rows.sort((a,b)=>b.s-a.s);
  return {legal:legal.length, rows};
}
function searchBest(fen,depth){
  const s=new Searcher(new Evaluation(DEFAULT_PARAMS,{mode:DEFAULT_PARAMS.search.evalMode}), DEFAULT_PARAMS, {tt:new TranspositionTable(16)});
  const r=s.search(Position.fromFEN(fen),{depth,nodes:300000});
  return {uci:moveToUci(r.move), score:r.score, nodes:r.nodes, completed:r.completed};
}
let disagreeStaticD4=0, disagreeD1D4=0, disagreeD2D4=0, staticBestNotInD4Top3=0;
const details=[];
for(const e of entries){
  const sr=staticRank(e.fen);
  const d1=searchBest(e.fen,1); const d2=searchBest(e.fen,2); const d4=searchBest(e.fen,4);
  const staticTop=sr.rows[0]?.uci; const staticTop3=new Set(sr.rows.slice(0,3).map(r=>r.uci));
  const staticRankOfD4 = sr.rows.findIndex(r=>r.uci===d4.uci)+1;
  if(staticTop!==d4.uci) disagreeStaticD4++;
  if(d1.uci!==d4.uci) disagreeD1D4++;
  if(d2.uci!==d4.uci) disagreeD2D4++;
  if(!staticTop3.has(d4.uci)) staticBestNotInD4Top3++;
  details.push({id:e.id, legal:sr.legal, staticTop, d1:d1.uci,d2:d2.uci,d4:d4.uci, staticRankOfD4, d4Score:d4.score});
}
console.log(JSON.stringify({n:entries.length, disagreeStaticD4, disagreeD1D4, disagreeD2D4, staticBestNotInD4Top3}));
for(const d of details) console.log(JSON.stringify(d));
