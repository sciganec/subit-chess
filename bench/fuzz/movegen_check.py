import json, sys, collections, chess
errs = collections.Counter(); ex = {}
def rec(k, info):
    errs[k] += 1; ex.setdefault(k, info)
n = 0
for line in open(sys.argv[1]):
    d = json.loads(line)
    if 'err' in d: rec('engine:' + d['err'], d); continue
    n += 1
    b = chess.Board(d['fen'])
    mine = {m for m, _ in d['moves']}; ref = {m.uci() for m in b.legal_moves}
    if mine != ref: rec('legal-moves differ', {'fen': d['fen'], 'only_engine': sorted(mine - ref), 'only_ref': sorted(ref - mine)})
    if d['inCheck'] != b.is_check(): rec('inCheck differs', d['fen'])
    # result FENs: board/stm/castling must match; ep compared separately
    for u, cf in d['moves']:
        if u not in ref: continue
        c = b.copy(); c.push(chess.Move.from_uci(u))
        a = cf.split(); r = c.fen(en_passant='fen').split()
        if a[:3] != r[:3]: rec('child board/stm/castling differ', {'fen': d['fen'], 'move': u, 'engine': cf, 'ref': c.fen()})
        elif a[3] != r[3]:
            # engine ep vs python-chess's FEN-style ep (set after every double push)
            rec('child ep field differs (fen-style)', {'fen': d['fen'], 'move': u, 'engine': cf, 'ref': c.fen(en_passant='fen')})
        if a[4:] != r[4:]: rec('child clocks differ', {'fen': d['fen'], 'move': u, 'engine': cf, 'ref': c.fen()})
    # terminal states
    over = b.is_checkmate() or b.is_stalemate()
    if b.is_checkmate() and d['status'] != 'checkmate': rec('mate not detected', d['fen'])
    if b.is_stalemate() and d['status'] != 'stalemate': rec('stalemate not detected', d['fen'])
    if d['status'] == 'checkmate' and not b.is_checkmate(): rec('false mate', d['fen'])
    if d['status'] == 'stalemate' and not b.is_stalemate(): rec('false stalemate', d['fen'])
    # insufficient material: engine claim must imply the reference claim (a false claim would end a live game)
    if d['insuff'] and not b.is_insufficient_material(): rec('engine insufficient but ref sufficient (FALSE DRAW)', d['fen'])
    if b.is_insufficient_material() and not d['insuff']: rec('ref insufficient but engine not (missed dead position)', d['fen'])
print('positions', n)
for k, v in errs.most_common(): print(f'{v:7d}  {k}\n         e.g. {json.dumps(ex[k])[:330]}')
if not errs: print('NO DIFFERENCES')
