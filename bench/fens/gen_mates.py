#!/usr/bin/env python3
"""Generate bench/fens/mates.epd: positions with a *proved* forced mate for the side to move.

Ground truth comes from an exhaustive solver written here on top of python-chess move generation (a test oracle only;
the engine shares no code with it). A position is kept when the mate in N exists, there is no shorter mate, and the set of
first moves that force mate in N is recorded as `bm` (all of them, so any correct answer passes). Positions come from
seeded random games biased towards captures and checks, so they are reproducible.

  pip install chess
  python3 bench/fens/gen_mates.py --seed 1 --per-n 40 --out bench/fens/mates.epd
"""
import argparse, random, sys, chess

def mate_in(b, n, deadline_nodes):
    """True if the side to move can force checkmate within n of its own moves. deadline_nodes is a one-element list."""
    if n <= 0: return False
    for m in list(b.legal_moves):
        deadline_nodes[0] -= 1
        if deadline_nodes[0] < 0: raise TimeoutError
        b.push(m)
        if b.is_checkmate(): b.pop(); return True
        ok = False
        if n > 1 and not b.is_stalemate() and not b.is_insufficient_material():
            ok = True
            for r in list(b.legal_moves):
                b.push(r)
                good = mate_in(b, n - 1, deadline_nodes)
                b.pop()
                if not good: ok = False; break
        b.pop()
        if ok: return True
    return False

def mating_first_moves(b, n, budget):
    out = []
    for m in list(b.legal_moves):
        b.push(m)
        if b.is_checkmate(): ok = True
        elif n == 1 or b.is_stalemate() or b.is_insufficient_material(): ok = False
        else:
            ok = True
            for r in list(b.legal_moves):
                b.push(r); good = mate_in(b, n - 1, budget); b.pop()
                if not good: ok = False; break
        b.pop()
        if ok: out.append(m)
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--seed', type=int, default=1); ap.add_argument('--per-n', type=int, default=40)
    ap.add_argument('--max-n', type=int, default=3); ap.add_argument('--out', default='bench/fens/mates.epd'); ap.add_argument('--node-budget', type=int, default=400000)
    a = ap.parse_args(); rnd = random.Random(a.seed)
    found = {n: [] for n in range(1, a.max_n + 1)}; seen = set(); games = 0
    while any(len(v) < a.per_n for v in found.values()) and games < 20000:
        games += 1; b = chess.Board(); taken = False
        for ply in range(rnd.randint(20, 120)):
            ms = list(b.legal_moves)
            if not ms or b.is_game_over(): break
            tac = [m for m in ms if b.is_capture(m) or b.gives_check(m)]
            m = rnd.choice(tac) if tac and rnd.random() < 0.55 else rnd.choice(ms)
            b.push(m)
            if ply < 14 or b.is_game_over(): continue
            key = b._transposition_key()
            if key in seen or b.is_check() and rnd.random() < 0.5: continue
            seen.add(key)
            # cheap filter: a mate needs the enemy king to be short of escape squares or a check available
            for n in range(1, a.max_n + 1):
                if len(found[n]) >= a.per_n: continue
                if n == 3 and sum(1 for _ in b.legal_moves if b.gives_check(_)) == 0: break
                budget = [a.node_budget]
                try:
                    if not mate_in(b, n, budget): continue
                    shorter = any(mate_in(b, k, [a.node_budget]) for k in range(1, n))
                    if shorter: break
                    firsts = mating_first_moves(b, n, [a.node_budget * 4])
                except TimeoutError:
                    continue
                if firsts and len(firsts) <= 3:
                    found[n].append((b.fen(), n, [b.san(m) for m in firsts])); print(f'mate in {n}: {len(found[n])}/{a.per_n}', file=sys.stderr)
                    taken = True      # one position per game keeps the suite diverse
                break
            if taken: break
    with open(a.out, 'w') as f:
        f.write('# Forced-mate suite: every position has a proved mate in N for the side to move (exhaustive solver, bench/fens/gen_mates.py).\n')
        f.write(f'# bm = all first moves that force mate in N; id = mateN-k. Generated with seed {a.seed}; see gen_mates.py.\n')
        for n in sorted(found):
            for k, (fen, nn, sans) in enumerate(found[n], 1):
                f.write(f'{" ".join(fen.split()[:4])} bm {" ".join(sans)}; id "mate{nn}-{k}";\n')
    print({n: len(v) for n, v in found.items()}, 'games', games, file=sys.stderr)

if __name__ == '__main__': main()
