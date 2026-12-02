import json
import sys

out = sys.argv[1]
A = []
B = []
teams = ['612', '618', '671', '711']
for i in range(1, 41):
    t = teams[i % 4]
    a = {'taskrsrcId': 1000 + i, 'team': t, 'project': 'S.040' if i % 2 else 'S.041', 'budgetHrs': 100 + i,
         'actualHrs': float(i), 'remainingHrs': float(50 + i), 'status': 'In Progress' if i % 3 else 'Not Started'}
    A.append(a)
    if i in (39, 40):
        continue  # only in A
    b = dict(a)
    if i % 5 == 0:
        b['remainingHrs'] = a['remainingHrs'] - 10
    if i % 7 == 0:
        b['budgetHrs'] = a['budgetHrs'] + 20
    if i in (3, 6):
        b['status'] = 'Completed'
    if i == 11:
        b['remainingHrs'] = a['remainingHrs'] + 0.005  # below the tolerance
    B.append(b)
for j in (41, 42, 43):
    B.append({'taskrsrcId': 1000 + j, 'team': '618', 'project': 'S.042', 'budgetHrs': 10, 'actualHrs': 0.0,
              'remainingHrs': 10.0, 'status': 'Not Started'})
ma = {r['taskrsrcId']: r for r in A}
mb = {r['taskrsrcId']: r for r in B}
common = [k for k in ma if k in mb]
exp = {
    'onlyInA': sum(1 for k in ma if k not in mb),
    'onlyInB': sum(1 for k in mb if k not in ma),
    'common': len(common),
    'differing: Remaining Hrs': sum(1 for k in common if abs(ma[k]['remainingHrs'] - mb[k]['remainingHrs']) > 0.01),
    'differing: Budget Hrs': sum(1 for k in common if abs(ma[k]['budgetHrs'] - mb[k]['budgetHrs']) > 0.01),
    'differing: Status': sum(1 for k in common if ma[k]['status'] != mb[k]['status']),
    'remainingA': round(sum(r['remainingHrs'] for r in A), 6),
    'remainingB': round(sum(r['remainingHrs'] for r in B), 6),
}
d = {
    'description': 'Synthetic twin of the X-07 golden test (QA 2026-12-02 CM-04): two P6 assignment pulls with one '
                   'data date. A = raw pull, B = the same pull edited (2 rows only in A, 3 only in B, Remaining / '
                   'Budget / Status changes, one 0.005 h change below the tolerance). Hand-built, no company data.',
    'assignmentsA': A,
    'assignmentsB': B,
    'expected': exp,
}
with open(out, 'w') as f:
    json.dump(d, f, indent=1)
    f.write('\n')
print(exp)
