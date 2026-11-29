import fs from 'fs';
import { Position, moveToUci, MOVE_FLAGS, FLAG_CAPTURE, FLAG_PROMO, FLAG_EP } from '../src/engine/core.mjs';
import { Evaluation, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { Searcher, TranspositionTable } from '../src/engine/search.mjs';

const cases = [
  ['mate_backrank','6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'],
  ['mate_smothered','6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1'],
  ['mate_quiet','6k1/8/6K1/8/8/8/8/7R w - - 0 1'],
  ['mate_ladder','7k/R7/8/8/8/8/8/1R5K w - - 0 1'],
  ['queen_tactic','3r2k1/5ppp/8/Q7/7q/8/8/3R2K1 w - - 0 1'],
  ['nmp_pawn_end','8/8/8/8/8/8/4P3/4K2k w - - 0 1'],
  ['qsearch_incheck','4r2k/8/8/8/8/8/4K3/4R3 w - - 0 1'],
  ['qsearch_promo','3r4/4P3/8/8/8/8/8/4K2k w - - 0 1'],
  ['qsearch_ep','4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'],
  ['tension_opening','r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQR1K1 w - - 0 7'],
  ['kiwipete','r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'],
  ['endgame_tension','8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'],
];

function analyze(fen, mv, ev){
  const pos=Position.fromFEN(fen);
  const flags=MOVE_FLAGS(mv);
  const isCap=!!(flags&(FLAG_CAPTURE|FLAG_PROMO|FLAG_EP));
  const isPromo=!!(flags&FLAG_PROMO);
  pos.pushRep(); const u=pos.makeMove(mv);
  const inCheck=pos.inCheck();
  const legal=pos.legalMoves();
  let terminal=null, score=null;
  if(legal.length===0){ terminal = inCheck ? 'mate' : 'stalemate'; score = inCheck?100000:0; }
  else score = -ev.fast(pos);
  pos.unmakeMove(u); pos.popRep();
  return {uci:moveToUci(mv), isCap,isPromo,givesCheck:inCheck, terminal, static:score};
}
function staticRank(fen,ev){
  const pos=Position.fromFEN(fen); const legal=pos.legalMoves();
  const rows=legal.map(m=>analyze(fen,m,ev));
  rows.sort((a,b)=>b.static-a.static);
  return rows;
}
function searchBest(fen,depth){
  const s=new Searcher(new Evaluation(DEFAULT_PARAMS,{mode:DEFAULT_PARAMS.search.evalMode}), DEFAULT_PARAMS, {tt:new TranspositionTable(16)});
  const r=s.search(Position.fromFEN(fen),{depth,nodes:300000});
  return {uci:moveToUci(r.move), score:r.score, completed:r.completed, nodes:r.nodes};
}
const ev=new Evaluation(DEFAULT_PARAMS,{mode:DEFAULT_PARAMS.search.evalMode});
let d4neStatic=0, d4neD2=0, staticOutsideTop3=0, tacticalMissSignal=0;
for(const [name,fen] of cases){
  const sr=staticRank(fen,ev);
  const d1=searchBest(fen,1), d2=searchBest(fen,2), d4=searchBest(fen,4);
  const staticTop=sr[0]; const d4Row=sr.find(r=>r.uci===d4.uci);
  const staticRankOfD4=sr.findIndex(r=>r.uci===d4.uci)+1;
  const inTop3=staticRankOfD4>0 && staticRankOfD4<=3;
  if(staticTop.uci!==d4.uci) d4neStatic++;
  if(d2.uci!==d4.uci) d4neD2++;
  if(!inTop3) staticOutsideTop3++;
  // signal: d4 chose mate/tactical but static top-1 wasn't that move, or d4 chose move static ranked low
  const d4IsTactical = d4Row && (d4Row.terminal==='mate' || d4Row.givesCheck || d4Row.isCap || d4Row.isPromo);
  if(d4IsTactical && staticRankOfD4>1) tacticalMissSignal++;
  console.log(JSON.stringify({name,legal:sr.length,staticTop:staticTop.uci,staticTopFlags:{cap:staticTop.isCap,chk:staticTop.givesCheck,term:staticTop.terminal},d1:d1.uci,d2:d2.uci,d4:d4.uci,d4Score:d4.score,staticRankOfD4,d4Flags:d4Row?{cap:d4Row.isCap,chk:d4Row.givesCheck,term:d4Row.terminal}:null}));
}
console.log(JSON.stringify({summary:{n:cases.length,d4neStatic,d4neD2,staticOutsideTop3,tacticalMissSignal}}));
