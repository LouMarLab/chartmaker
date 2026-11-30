"""Side experiments for docs/research/C-rebalancing.md (run from repo root):
1. working-day vs calendar-day spreading (which reproduces the workbook grid?)
2. greedy vs LP on random instances and on the workbook's alternative capacities
3. curve-mode demand (Flat/Front/Back/Bell) computed from the workbook formulas"""
import sys, os, math, random, copy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebalance_ref as rr

p6, hist, inp = rr.load()
R = rr.run(p6, hist, inp)

# 1. working-day spreading alternative
def wd_spread(start, fin, cap, qs):
    s = math.floor(min(start, cap)); f = math.floor(min(fin, cap))
    days = [d for d in range(s, f + 1) if rr.to_date(d).weekday() < 5] or [s]
    out = []
    for q in qs:
        out.append(sum(1 for d in days if q['start'] <= d < q['next']) / len(days))
    return out
qs = R['quarters']
caps = [rr.eomonth(rr.ser(m)) for m in inp['milestones']]
alt = []
for j, p in enumerate(inp['projects']):
    row = [0.0] * 12
    for r in p6:
        if r['proj'] != p or r['team'][:1] != '6' or r['rem'] == 0: continue
        sh = wd_spread(r['start'], r['fin'], caps[j], qs)
        for q in range(12): row[q] += r['rem'] * (1 + R['margin600']) * sh[q]
    alt.append(row)
print('Spreading test (first 4 quarters):')
for j, p in enumerate(inp['projects']):
    print(' ', p, 'calendar-day', [round(x, 2) for x in R['demand'][j][:6]])
    print(' ', p, 'working-day ', [round(x, 2) for x in alt[j][:6]])

# 2. greedy vs LP
def lp_obj(demand, capq, prios):
    RR = dict(demand=demand, capq=capq, _prios=prios)
    return rr.lp_check(RR)[0]
def greedy_obj(demand, capq, prios):
    order = [prios.index(k) for k in (1, 2, 3)]
    s, b = rr.greedy([demand[j] for j in order], capq)
    sched = [None] * 3
    for k, j in enumerate(order): sched[j] = (s[k], b[k])
    return sum((4 - prios[j]) * (q + 1) * sched[j][0][q] for j in range(3) for q in range(12)) + 1000 * sum(sched[j][1][11] for j in range(3))
w = [q['weeks'] for q in qs]
for name, c in (('recent', R['cap_recent']), ('best', R['cap_best']), ('half-recent', R['cap_recent'] / 2)):
    capq = [c * x for x in w]
    print(f'LP vs greedy, capacity {name}: LP {lp_obj(R["demand"], capq, inp["priorities"]):.4f} greedy {greedy_obj(R["demand"], capq, inp["priorities"]):.4f}')
random.seed(1)
worst = 0
for it in range(300):
    dem = [[random.choice([0, 0, random.uniform(0, 1e5)]) for q in range(12)] for j in range(3)]
    capq = [random.uniform(0, 1.2e5) for q in range(12)]
    pr = random.sample([1, 2, 3], 3)
    a, g = lp_obj(dem, capq, pr), greedy_obj(dem, capq, pr)
    worst = max(worst, (g - a) / max(1, abs(a)))
print('random instances: max relative excess of greedy over LP =', worst)

# 3. curve modes
for curve in ('Flat', 'Front-loaded', 'Back-loaded', 'Bell'):
    i2 = copy.deepcopy(inp); i2['demand_basis'] = 'Curve'; i2['curve'] = curve
    R2 = rr.run(p6, hist, i2)
    print(curve, [[round(x, 2) for x in row[:7]] for row in R2['demand']], 'obj', round(R2['objective'], 2),
          'finish', R2['finish_label'], 'peak', round(R2['peak_backlog'], 2))
# not-started-only margin
i3 = copy.deepcopy(inp); i3['apply_to'] = 'Not-started work only'
R3 = rr.run(p6, hist, i3)
print('Not-started only: total', round(R3['rem_incl'], 2), 'applied', R3['margin_applied'])

# 2b. split random instances by whether greedy schedules everything
random.seed(2)
full, short = 0.0, 0.0
nf = ns = 0
for it in range(400):
    dem = [[random.choice([0, 0, random.uniform(0, 1e5)]) for q in range(12)] for j in range(3)]
    capq = [random.uniform(0, 1.5e5) for q in range(12)]
    pr = random.sample([1, 2, 3], 3)
    order = [pr.index(k) for k in (1, 2, 3)]
    s, b = rr.greedy([dem[j] for j in order], capq)
    uns = sum(b[k][11] for k in range(3))
    a, g = lp_obj(dem, capq, pr), greedy_obj(dem, capq, pr)
    rel = (g - a) / max(1, abs(a))
    if uns < 1e-6: full = max(full, rel); nf += 1
    else: short = max(short, rel); ns += 1
print(f'greedy-LP gap: all hours scheduled ({nf} cases) max rel {full:.2e}; some unscheduled ({ns} cases) max rel {short:.2e}')
# which hull does the LP leave unscheduled in the half-recent case?
capq = [R['cap_recent'] / 2 * x for x in w]
RR = dict(demand=R['demand'], capq=capq, _prios=inp['priorities'])
obj, x = rr.lp_check(RR)
print('half-recent LP unscheduled per hull:', [round(v, 1) for v in x[36:39]])
order = [inp['priorities'].index(k) for k in (1, 2, 3)]
s, b = rr.greedy([R['demand'][j] for j in order], capq)
print('half-recent greedy unscheduled per hull:', [round(b[k][11], 1) for k in range(3)])
