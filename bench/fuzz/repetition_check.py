import json, sys, collections, chess
games = collections.defaultdict(list)
for line in open(sys.argv[1]):
    d = json.loads(line)
    if 'err' in d: continue
    games[d['g']].append(d)
diff = collections.Counter(); ex = {}; tot = 0; maxrep = 0
for g, recs in games.items():
    recs.sort(key=lambda r: r['ply'])
    seen = collections.Counter()
    for r in recs:
        b = chess.Board(r['fen']); key = b._transposition_key()   # board, turn, castling, legal-ep: FIDE equality
        seen[key] += 1
        tot += 1; maxrep = max(maxrep, seen[key])
        if r['rep'] != seen[key]:
            diff[(r['rep'], seen[key])] += 1; ex.setdefault((r['rep'], seen[key]), (g, r['ply'], r['fen']))
print('positions', tot, 'max FIDE repetition seen', maxrep)
print('mismatches (engine, reference):', dict(diff)); print(ex)
