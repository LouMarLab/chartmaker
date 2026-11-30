"""Research B: profile the P6 query exports and quantify every anomaly/check.

Run from the repo root (reads sample-data by relative path):

    python3 -I tools/research/B/analyze.py            # writes docs/research/golden/p6-profile.json
    RB_CACHE=/some/scratch/rb.pkl python3 -I ...      # optional pickle cache outside the repo

Output is aggregates only (counts, sums, code lists, project short names);
no data rows, activity names or activity IDs are written.
"""
import collections
import json
import math
import os
import re
import sys

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from load import load_all, iso, serial_to_date  # noqa: E402
import xml_cell_types  # noqa: E402

OUT = "docs/research/golden/p6-profile.json"

# ---- workbook constants (Manhour Rebalancing Inputs sheet) -------------------
PROJ_LIST = ["S.040", "S.041", "S.042"]
MILESTONE_EOM = {"S.040": "2027-03-31", "S.041": "2027-09-30", "S.042": "2028-02-29"}
INCLUDE_LIST = ["S.033", "S.034", "S.035", "S.036", "S.037", "S.038", "S.040", "S.041",
                "S.042", "ST02", "T.120", "T.121"]
EXCL_TEAMS = ["607", "655"]
STD_HRS = 40
TOL = 0.005  # hours tolerance for equality tests


def r2(x, n=2):
    if x is None:
        return None
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        if math.isnan(x):
            return None
        return round(float(x), n)
    return x


def ser(x):
    """Serial -> {serial, iso}."""
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return {"serial": r2(x, 6), "iso": iso(x)}


def serial_of(datestr):
    return float((pd.Timestamp(datestr) - pd.Timestamp("1899-12-30")).days)


def hrs(df, cols=("Budget Hrs", "Actual Hrs", "Remaining Hrs")):
    return {c.split()[0].lower(): r2(df[c].sum()) for c in cols}


# ---- project-code normalisation ---------------------------------------------
CODE_RE = re.compile(r"^\s*(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*?)\s*$", re.I)


def canon(raw):
    """Return (canonical, suffix, isCopy, rule). See B-p6-queries.md §6."""
    s = re.sub(r"\s+", " ", str(raw)).strip()
    m = CODE_RE.match(s)
    if not m:
        return (s.upper(), "", False, "unrecognised")
    prefix, digits, rest = m.group(1), m.group(2), m.group(3)
    rule = "prefix+digits"
    if prefix is None:
        prefix, rule = "S", "missing S. prefix -> S"
        if len(digits) != 3:
            return (s.upper(), "", False, "unrecognised")
    prefix = prefix.upper()
    if prefix == "S" and len(digits) == 2:
        digits = "0" + digits
    suffix = re.sub(r"^[\s\-\._]+", "", rest).strip()
    return (prefix + digits, suffix, suffix != "", rule)


# ---- generic column profile ---------------------------------------------------
SUPPRESS_VALUES = {"Activity ID", "Activity Name"}  # company text: pattern stats only
DATE_COLS = {"Planned Start", "Planned Finish", "Actual Start", "Actual Finish", "Remaining Start",
             "Remaining Finish", "Early Start", "Early Finish", "Late Finish", "Data Date",
             "Period Start", "Period End"}


def profile_col(s, name):
    p = {"nulls": int(s.isna().sum()), "nonNull": int(s.notna().sum()), "distinct": int(s.nunique())}
    nn = s.dropna()
    if name in DATE_COLS:
        p["kind"] = "excel-serial-date"
        if len(nn):
            p["min"], p["max"] = ser(nn.min()), ser(nn.max())
            fr = (nn % 1).round(6).value_counts().head(6)
            p["timeOfDayTop"] = [{"fraction": float(k), "hhmm": "%02d:%02d" % divmod(round(k * 1440), 60), "count": int(v)} for k, v in fr.items()]
            top = nn.value_counts().head(5)
            p["top"] = [{"value": ser(k), "count": int(v)} for k, v in top.items()]
    elif pd.api.types.is_numeric_dtype(s):
        p["kind"] = "number"
        if len(nn):
            p.update(min=r2(nn.min(), 6), max=r2(nn.max(), 6), sum=r2(nn.sum(), 4),
                     zeros=int((nn == 0).sum()), negatives=int((nn < 0).sum()),
                     nonInteger=int((nn % 1 != 0).sum()))
            if p["distinct"] <= 30 or name in ("Calendar Hrs/Week",):
                p["top"] = [{"value": r2(k, 6), "count": int(v)} for k, v in nn.value_counts().head(10).items()]
    else:
        p["kind"] = "text"
        lens = nn.str.len()
        if len(nn):
            p.update(minLen=int(lens.min()), maxLen=int(lens.max()),
                     leadingOrTrailingSpace=int((nn != nn.str.strip()).sum()),
                     numericLooking=int(nn.str.fullmatch(r"-?\d+(\.\d+)?").sum()))
        if name in SUPPRESS_VALUES:
            shape = nn.str.replace(r"\d", "9", regex=True).str.replace(r"[A-Za-z]", "A", regex=True)
            p["shapeTop"] = [{"shape": k, "count": int(v)} for k, v in shape.value_counts().head(8).items()]
        elif name == "WBS":
            p["top"] = None  # see wbs section
        else:
            vc = nn.value_counts()
            lim = 200 if p["distinct"] <= 200 else 15
            p["top" if p["distinct"] > 200 else "values"] = [{"value": k, "count": int(v)} for k, v in vc.head(lim).items()]
    return p


def profile(df, header):
    return {c: profile_col(df[c], c) for c in header}


# ---- WBS ------------------------------------------------------------------------
def wbs_levels(row_proj, wbs):
    """WBS starts with the project short name, which itself contains a dot (S.040)."""
    if isinstance(wbs, str) and wbs.startswith(row_proj + "."):
        return [row_proj] + wbs[len(row_proj) + 1:].split(".")
    return wbs.split(".") if isinstance(wbs, str) else []


def wbs_section(a):
    lv = [wbs_levels(p, w) for p, w in zip(a["Project"], a["WBS"])]
    starts_with_proj = int(sum(1 for p, w in zip(a["Project"], a["WBS"]) if isinstance(w, str) and w.startswith(p + ".")))
    depth = collections.Counter(len(x) for x in lv)
    l2 = collections.Counter(".".join(x[:2]) for x in lv)
    l3 = collections.Counter(x[2] if len(x) > 2 else None for x in lv)
    l4 = collections.Counter(x[3] if len(x) > 3 else None for x in lv)
    l5 = collections.Counter(x[4] if len(x) > 4 else None for x in lv)
    l6 = collections.Counter(x[5] if len(x) > 5 else None for x in lv)
    naive = collections.Counter(len(w.split(".")) for w in a["WBS"])
    return {
        "wbsStartsWithProjectDot": starts_with_proj,
        "rows": len(a),
        "distinctWbs": int(a["WBS"].nunique()),
        "depthLevels_projectAsOneLevel": {str(k): v for k, v in sorted(depth.items())},
        "naiveDotSplitParts": {str(k): v for k, v in sorted(naive.items())},
        "level1": dict(collections.Counter(x[0] for x in lv)),
        "level1_2": dict(l2),
        "level3_distinct": len([k for k in l3 if k]),
        "level3_top": [[k, v] for k, v in l3.most_common(25)],
        "level4_distinct": len([k for k in l4 if k]),
        "level4_top": [[k, v] for k, v in l4.most_common(25)],
        "level5_distinct": len([k for k in l5 if k]),
        "level5_top": [[k, v] for k, v in l5.most_common(25)],
        "level6_values": [[k, v] for k, v in l6.most_common(25)],
    }


# ---- diffs ------------------------------------------------------------------------
def diff_assign(q, p, header):
    out = {"rowsQuery2": len(q), "rowsP6_Data": len(p)}
    a, b = set(q.taskrsrc_id), set(p.taskrsrc_id)
    out.update(onlyQuery2=len(a - b), onlyP6_Data=len(b - a), both=len(a & b))
    oq, op = q[~q.taskrsrc_id.isin(b)], p[~p.taskrsrc_id.isin(a)]
    out["onlyQuery2_breakdown"] = [dict(project=k[0], status=k[1], team=k[2], rows=int(len(g)), **hrs(g)) for k, g in oq.groupby(["Project", "Status", "Team"])]
    out["onlyP6_Data_breakdown"] = [dict(project=k[0], status=k[1], team=k[2], rows=int(len(g)), **hrs(g)) for k, g in op.groupby(["Project", "Status", "Team"])]
    m = q.merge(p, on="taskrsrc_id", suffixes=("_q", "_p"))
    ch = {}
    for c in header:
        if c == "taskrsrc_id":
            continue
        x, y = m[c + "_q"], m[c + "_p"]
        diff = ~((x == y) | (x.isna() & y.isna()))
        if diff.sum():
            e = {"rows": int(diff.sum())}
            if pd.api.types.is_numeric_dtype(x):
                dd = (y - x)[diff]
                e.update(nullToValue=int((x.isna() & y.notna())[diff].sum()), valueToNull=int((x.notna() & y.isna())[diff].sum()))
                if c not in DATE_COLS:
                    e.update(netChange=r2(dd.sum()), increased=int((dd > 0).sum()), decreased=int((dd < 0).sum()))
                else:
                    e.update(medianShiftDays=r2(dd.dropna().median(), 3))
            ch[c] = e
    out["changedColumns_onCommonKeys"] = ch
    st = m[m.Status_q != m.Status_p].groupby(["Status_q", "Status_p"]).size()
    out["statusTransitions"] = [{"from": k[0], "to": k[1], "rows": int(v)} for k, v in st.items()]
    tm = m[m.Team_q != m.Team_p].groupby(["Team_q", "Team_p"]).size()
    out["teamChanges"] = [{"from": k[0], "to": k[1], "rows": int(v)} for k, v in tm.items()]
    out["rowPositionIdentical"] = int((m._row_q == m._row_p).sum())
    out["totals"] = {"Query2": hrs(q), "P6_Data": hrs(p)}
    out["dataDates"] = {"Query2": [ser(x) for x in sorted(q["Data Date"].unique())], "P6_Data": [ser(x) for x in sorted(p["Data Date"].unique())]}
    return out


def diff_hist(q, p):
    K = ["Project", "Period Start", "Team"]
    m = q.merge(p, on=K, how="outer", suffixes=("_q", "_p"), indicator=True)
    out = {"rowsQuery3": len(q), "rowsP6_History": len(p),
           "keyUnique": {"Query3": int(not q.duplicated(K).any()), "P6_History": int(not p.duplicated(K).any())},
           "both": int((m._merge == "both").sum()), "onlyQuery3": int((m._merge == "left_only").sum()),
           "onlyP6_History": int((m._merge == "right_only").sum())}
    lo, ro = m[m._merge == "left_only"], m[m._merge == "right_only"]
    out["onlyQuery3_byPeriod"] = {iso(k): int(v) for k, v in lo.groupby("Period Start").size().items()}
    out["onlyQuery3_hours"] = r2(lo["Actual Hrs_q"].sum())
    out["onlyQuery3_byProject"] = {k: {"rows": int(len(g)), "hours": r2(g["Actual Hrs_q"].sum())} for k, g in lo.groupby("Project")}
    out["onlyP6_History_byProject"] = {k: {"rows": int(len(g)), "hours": r2(g["Actual Hrs_p"].sum()), "firstPeriod": iso(g["Period Start"].min()), "lastPeriod": iso(g["Period Start"].max())} for k, g in ro.groupby("Project")}
    out["onlyP6_History_hours"] = r2(ro["Actual Hrs_p"].sum())
    b = m[m._merge == "both"]
    ch = {}
    for c in ["Project Group", "Period Name", "Period End", "Actual Hrs", "Activities Worked"]:
        x, y = b[c + "_q"], b[c + "_p"]
        diff = ~((x == y) | (x.isna() & y.isna()))
        e = {"rows": int(diff.sum())}
        if diff.sum() and c in ("Actual Hrs", "Activities Worked"):
            e["net"] = r2((y - x)[diff].sum())
            e["periods"] = sorted({iso(v) for v in b[diff]["Period Start"]})
        ch[c] = e
    out["changedOnCommonKeys"] = ch
    out["periodRange"] = {"Query3": [iso(q["Period Start"].min()), iso(q["Period Start"].max())],
                          "P6_History": [iso(p["Period Start"].min()), iso(p["Period Start"].max())]}
    out["distinctPeriods"] = {"Query3": int(q["Period Start"].nunique()), "P6_History": int(p["Period Start"].nunique())}
    out["totals"] = {"Query3": {"hours": r2(q["Actual Hrs"].sum()), "activitiesWorked": int(q["Activities Worked"].sum())},
                     "P6_History": {"hours": r2(p["Actual Hrs"].sum()), "activitiesWorked": int(p["Activities Worked"].sum())}}
    return out


def sort_order_ok(df, keys):
    k = df[keys].astype(str).agg("\x00".join, axis=1).tolist()
    bad = sum(1 for x, y in zip(k, k[1:]) if x > y)
    return {"keys": keys, "adjacentPairsOutOfOrder_ordinalCompare": bad}


# ---- team facts ------------------------------------------------------------------
def expected_dept(team):
    if not isinstance(team, str):
        return None
    if re.fullmatch(r"60\d", team):
        return "P600"
    if team.startswith("7"):
        return "7100"
    if re.fullmatch(r"6[1-9]\d", team):
        return team[:2] + "00"
    if re.fullmatch(r"6[1-9]00", team):
        return team
    return None


def team_facts(a, h):
    def fam_table(codes_counter):
        fam = collections.defaultdict(list)
        for c in sorted(codes_counter):
            fam[c[:2]].append(c)
        return dict(fam)
    at, ht = set(a.Team.dropna()), set(h.Team.dropna())
    out = {
        "assignmentTeams": sorted(at), "historyTeams": sorted(ht),
        "assignmentTeamFamilies": fam_table(at), "historyTeamFamilies": fam_table(ht),
        "teamsOnlyInAssignments": sorted(at - ht), "teamsOnlyInHistory": sorted(ht - at),
        "fourDigitTeams": {"assignments": sorted(t for t in at if len(t) == 4), "history": sorted(t for t in ht if len(t) == 4)},
        "notStartingWith6": {"assignments": sorted(t for t in at if not t.startswith("6")), "history": sorted(t for t in ht if not t.startswith("6"))},
        "supervisor6x0": {"assignmentsTeam": sorted(t for t in at if re.fullmatch(r"6\d0", t)),
                          "assignmentsResource": sorted(t for t in set(a["Resource ID"]) if re.fullmatch(r"6\d0", t)),
                          "history": sorted(t for t in ht if re.fullmatch(r"6\d0", t))},
        "departments": sorted(a.Department.dropna().unique()),
        "departmentToTeams": {k: sorted(g.Team.unique()) for k, g in a.groupby(a.Department.fillna("(blank)"))},
        "P600_teams": sorted(a[a.Department == "P600"].Team.unique()),
        "resourceIds": sorted(a["Resource ID"].unique()),
        "resourcesNotTeams": sorted(set(a["Resource ID"]) - at),
    }
    hh = h.copy()
    hh["len"] = hh.Team.str.len()
    out["historyByCodeLength"] = {str(k): {"rows": int(len(g)), "hours": r2(g["Actual Hrs"].sum())} for k, g in hh.groupby("len")}
    out["historyByFirstDigit"] = {k: {"rows": int(len(g)), "hours": r2(g["Actual Hrs"].sum())} for k, g in hh.groupby(hh.Team.str[0])}
    out["assignByFirstDigit"] = {k: dict(rows=int(len(g)), **hrs(g)) for k, g in a.groupby(a.Team.str[0])}
    out["assignByCodeLength"] = {str(k): dict(rows=int(len(g)), **hrs(g)) for k, g in a.groupby(a.Team.str.len())}
    # Is a 4-digit history code a sum of its family's 3-digit codes? (roll-up vs own activities)
    eq = tot = 0
    for (proj, ps), g in h.groupby(["Project", "Period Start"]):
        for t in g.Team[g.Team.str.len() == 4]:
            fam = t[:2]
            v = g[g.Team == t]["Actual Hrs"].sum()
            s = g[(g.Team.str.len() == 3) & (g.Team.str[:2] == fam)]["Actual Hrs"].sum()
            tot += 1
            eq += int(abs(v - s) < TOL and s != 0)
    out["fourDigitHistoryRowsEqualToSumOfFamily"] = {"rows": tot, "equal": eq}
    return out


# ---- P6 assignment checks -----------------------------------------------------------
def checks_assign(a, hist):
    a = a.copy()
    dd_vals = a["Data Date"].unique()
    dd = float(np.nanmax(dd_vals))
    plan_start = math.floor(dd) + 1
    B, A, R = a["Budget Hrs"], a["Actual Hrs"], a["Remaining Hrs"]
    a["eac"] = A + R
    a["diff"] = a["eac"] - B
    a["fam"] = a.Team.str[:2]
    is6 = a.Team.str.startswith("6")
    inproj = a.Project.isin(PROJ_LIST)
    out = {"dataDate": ser(dd), "planStart": ser(plan_start)}

    # P6-01 growth
    neq = a["diff"].abs() > TOL
    over, under = a["diff"] > TOL, a["diff"] < -TOL
    g15 = (B > 0) & (a["eac"] / B.where(B > 0) - 1 >= 0.15 - 1e-12)
    comp6 = (a.Status == "Completed") & is6 & ~a.Team.isin(EXCL_TEAMS)
    comp6_all = (a.Status == "Completed") & is6
    out["P6-01"] = {
        "rows": len(a),
        "actualPlusRemainingNotEqualBudget": {"rows": int(neq.sum()), "share": r2(neq.mean(), 4)},
        "over": {"rows": int(over.sum()), "hours": r2(a["diff"][over].sum())},
        "under": {"rows": int(under.sum()), "hours": r2(a["diff"][under].sum())},
        "growthGE15pct_budgetGT0": {"rows": int(g15.sum()), "budget": r2(B[g15].sum()), "eac": r2(a["eac"][g15].sum()), "vac": r2((B - a["eac"])[g15].sum())},
        "byHull": {k: {"budget": r2(g["Budget Hrs"].sum()), "eac": r2(g["eac"].sum()), "growthPct": r2(g["eac"].sum() / g["Budget Hrs"].sum() - 1, 5)} for k, g in a.groupby("Project")},
        "byFamily": {k: {"budget": r2(g["Budget Hrs"].sum()), "eac": r2(g["eac"].sum()), "growthPct": r2(g["eac"].sum() / g["Budget Hrs"].sum() - 1, 5) if g["Budget Hrs"].sum() else None} for k, g in a.groupby("fam")},
        "historicalOverrun_completed6xx_excl607_655": r2(A[comp6].sum() / B[comp6].sum() - 1, 6),
        "historicalOverrun_completed6xx_noExclusion": r2(A[comp6_all].sum() / B[comp6_all].sum() - 1, 6),
    }
    # P6-02..05
    def cnt(mask, extra=None):
        e = {"rows": int(mask.sum()), "budget": r2(B[mask].sum()), "actual": r2(A[mask].sum()), "remaining": r2(R[mask].sum())}
        return e
    out["P6-02_completedWithRemaining"] = cnt((a.Status == "Completed") & (R > 0))
    out["P6-03_notStartedWithActual"] = {
        "actualGT0_orActualStart": cnt((a.Status == "Not Started") & ((A > 0) | a["Actual Start"].notna())),
        "actualGT0": cnt((a.Status == "Not Started") & (A > 0)),
        "actualStartSet": cnt((a.Status == "Not Started") & a["Actual Start"].notna())}
    out["P6-04_zeroBudget"] = {
        "zeroBudgetRows": int((B == 0).sum()),
        "withActualOrRemaining": cnt((B == 0) & ((A > 0) | (R > 0))),
        "withActual": cnt((B == 0) & (A > 0)),
        "withRemaining": cnt((B == 0) & (R > 0)),
        "allZero": int(((B == 0) & (A == 0) & (R == 0)).sum())}
    out["P6-05_inProgressZeroRemaining"] = cnt((a.Status == "In Progress") & (R == 0))
    # status/date completeness facts
    out["statusDateMatrix"] = {s: {"rows": int(len(g)), "actualStartSet": int(g["Actual Start"].notna().sum()), "actualFinishSet": int(g["Actual Finish"].notna().sum()),
                                   "remainingStartSet": int(g["Remaining Start"].notna().sum()), "earlyStartSet": int(g["Early Start"].notna().sum()),
                                   "floatSet": int(g["Total Float Hrs"].notna().sum()), "remainingGT0": int((g["Remaining Hrs"] > 0).sum()),
                                   **hrs(g)} for s, g in a.groupby("Status")}
    # P6-06
    rs, rf = a["Remaining Start"], a["Remaining Finish"]
    out["P6-06_remainingZeroDuration"] = {"remainingGT0_RSequalsRF": cnt((R > 0) & (rs == rf)),
                                          "remainingGT0_sameCalendarDay": cnt((R > 0) & (np.floor(rs) == np.floor(rf))),
                                          "remainingGT0_missingRemainingDates": cnt((R > 0) & (rs.isna() | rf.isna()))}
    # P6-07 overdue stacked on data date
    first_wk_end = plan_start + 7
    m6 = is6 & inproj
    rem6 = R[m6].sum()
    wb_first = m6 & (rf.fillna(0) < first_wk_end)  # workbook: d_Fin<PlanStart+7 (blank -> 0)
    rs_first_day = (np.floor(rs) == plan_start)
    rs_first_wk = rs < first_wk_end
    ns = a.Status == "Not Started"
    team_share = []
    for t, g in a[m6].groupby("Team"):
        tr = g["Remaining Hrs"].sum()
        if tr <= 0:
            continue
        sh = g["Remaining Hrs"][g["Remaining Finish"].fillna(0) < first_wk_end].sum() / tr
        team_share.append((t, sh, tr))
    out["P6-07_overdueStacked"] = {
        "workbookDefinition": "share of remaining hours (teams 6*, projects on Inputs) with Remaining Finish < PlanStart+7",
        "share_RFbeforePlanStartPlus7": r2(R[wb_first].sum() / rem6, 6), "hours_RFbeforePlanStartPlus7": r2(R[wb_first].sum()), "remaining6xx": r2(rem6),
        "share_RSbeforePlanStartPlus7": r2(R[m6 & rs_first_wk].sum() / rem6, 6),
        "share_RSonPlanStartDay": r2(R[m6 & rs_first_day].sum() / rem6, 6),
        "rows_RSonPlanStartDay_allTeams": int(rs_first_day.sum()), "rows_RSexactlyPlanStart0600": int((rs == plan_start + 0.25).sum()),
        "notStarted_RSonPlanStartDay": {"rows": int((ns & rs_first_day).sum()), "ofNotStarted": int(ns.sum()), "share": r2((ns & rs_first_day).sum() / ns.sum(), 4),
                                        "remaining": r2(R[ns & rs_first_day].sum()), "remainingShareOfNotStarted": r2(R[ns & rs_first_day].sum() / R[ns].sum(), 4)},
        "inProgress_RSonPlanStartDay": {"rows": int(((a.Status == "In Progress") & rs_first_day).sum()), "ofInProgress": int((a.Status == "In Progress").sum())},
        "teamsByBand_RFdef": {"gt15pct_Review": sorted(t for t, s, _ in team_share if s > 0.15), "gt5pct_Info": sorted(t for t, s, _ in team_share if 0.05 < s <= 0.15),
                               "teamsWithRemaining": len(team_share)},
    }
    # P6-08 remaining finish after milestone month
    p8 = {}
    for p, e in MILESTONE_EOM.items():
        lim = serial_of(e) + 1  # end of the milestone month (exclusive)
        msk = (a.Project == p) & is6 & (R > 0) & (rf >= lim)
        p8[p] = {"milestoneMonthEnd": e, "rows": int(msk.sum()), "remaining": r2(R[msk].sum()), "latestRF": ser(rf[(a.Project == p) & (R > 0)].max())}
    out["P6-08_afterMilestoneMonth"] = p8
    # P6-09 float
    tf = a["Total Float Hrs"]
    rem_pos = R > 0
    nf = rem_pos & (tf <= 0)
    team_nf = []
    for t, g in a[rem_pos].groupby("Team"):
        sh = g["Remaining Hrs"][g["Total Float Hrs"] <= 0].sum() / g["Remaining Hrs"].sum()
        team_nf.append((t, sh))
    out["P6-09_float"] = {
        "remainingRowsWithFloatBlank": int((rem_pos & tf.isna()).sum()),
        "zeroOrNegativeFloat": {"rows": int(nf.sum()), "remaining": r2(R[nf].sum()), "shareOfRemaining": r2(R[nf].sum() / R[rem_pos].sum(), 4)},
        "negativeFloat": {"rows": int((rem_pos & (tf < 0)).sum()), "remaining": r2(R[rem_pos & (tf < 0)].sum())},
        "hoursWeightedFloatWeeks_std40": r2((R * tf)[rem_pos].sum() / R[rem_pos].sum() / STD_HRS, 3),
        "hoursWeightedFloatWeeks_calendar": r2((R * tf / a["Calendar Hrs/Week"])[rem_pos].sum() / R[rem_pos].sum(), 3),
        "teamsGE30pctNoFloat": sorted(t for t, s in team_nf if s >= 0.30),
        "floatHrsMin": r2(tf.min()), "floatHrsMax": r2(tf.max()),
    }
    # P6-10 actual dates
    AS, AF = a["Actual Start"], a["Actual Finish"]
    out["P6-10_actualDates"] = {"actualStartAfterDataDate": int((AS > dd).sum()), "actualFinishAfterDataDate": cnt(AF > dd),
                                "actualFinishWithoutStart": int((AF.notna() & AS.isna()).sum()), "actualStartAfterFinish": int((AS > AF).sum()),
                                "actualFinishMax": ser(AF.max()), "actualStartMax": ser(AS.max())}
    # P6-11 finish before start
    out["P6-11_finishBeforeStart"] = {k: int((a[f] < a[s]).sum()) for k, (s, f) in {
        "planned": ("Planned Start", "Planned Finish"), "remaining": ("Remaining Start", "Remaining Finish"), "early": ("Early Start", "Early Finish")}.items()}
    out["P6-11_finishBeforeStart"]["remainingFinishBeforePlanStart"] = cnt(rf < plan_start)
    out["P6-11_finishBeforeStart"]["remainingStartBeforePlanStart"] = int((rs < plan_start).sum())
    # P6-12 team coverage
    not6 = ~is6
    out["P6-12_team"] = {"missingTeam": int(a.Team.isna().sum()), "notStartingWith6": cnt(not6),
                         "notStartingWith6_byTeam": {t: dict(rows=int(len(g)), **hrs(g)) for t, g in a[not6].groupby("Team")},
                         "fourDigitTeam": cnt(a.Team.str.len() == 4),
                         "fourDigitTeam_byTeam": {t: dict(rows=int(len(g)), **hrs(g)) for t, g in a[a.Team.str.len() == 4].groupby("Team")}}
    # P6-13 mismatches
    mm_res = a.Team != a["Resource ID"]
    res_kind = np.where(a["Resource ID"].str.fullmatch(r"6\d0"), "resource is 6x0 supervisor",
                        np.where(a["Resource ID"].str[:2] == a.Team.str[:2], "same family", "other family"))
    a["_res_kind"] = res_kind
    a["_exp"] = a.Team.map(expected_dept)
    mm_dep = (a.Department != a["_exp"]) | a.Department.isna()
    out["P6-13_mismatch"] = {
        "teamVsResource": cnt(mm_res),
        "teamVsResource_byKind": {k: dict(rows=int(len(g)), **hrs(g)) for k, g in a[mm_res].groupby("_res_kind")},
        "teamVsResource_pairs": [{"team": k[0], "resource": k[1], "rows": int(len(g)), **hrs(g)} for k, g in a[mm_res].groupby(["Team", "Resource ID"])],
        "teamVsDepartment_rule": "expected dept: 60x->P600, 6[1-9]x->6[1-9]00, 6[1-9]00->itself, 7xx->7100",
        "teamVsDepartment": cnt(mm_dep),
        "teamVsDepartment_pairs": [{"team": k[0], "department": k[1], "rows": int(len(g)), **hrs(g)} for k, g in a[mm_dep].groupby(["Team", a.Department.fillna("(blank)")])],
    }
    # name bracket code vs department
    br = a["Activity Name"].str.extract(r"\[([^\]]*)\]\s*$")[0]
    out["activityNameBracketCode"] = {
        "withBracket": int(br.notna().sum()), "values": {k: int(v) for k, v in br.value_counts().items()},
        "bracketNotEqualDepartment": int((br.notna() & (br.str.strip() != a.Department)).sum())}
    # P6-14 duplicates
    out["P6-14_duplicates"] = {"duplicateTaskrsrcId": int(a.taskrsrc_id.duplicated().sum()),
                               "sameTaskSameResource_extraRows": int(a.duplicated(["task_id", "Resource ID"]).sum()),
                               "sameTaskSameResource_groups": int((a.groupby(["task_id", "Resource ID"]).size() > 1).sum()),
                               "sameTaskSameResourceSameRole_extraRows": int(a.duplicated(["task_id", "Resource ID", "Role"]).sum()),
                               "tasksWithMultipleAssignments": int((a.groupby("task_id").size() > 1).sum()),
                               "activityIdOnMultipleTaskIds": int((a.groupby("Activity ID").task_id.nunique() > 1).sum()),
                               "activityIdOnMultipleTaskIds_sameProject": int((a.groupby(["Project", "Activity ID"]).task_id.nunique() > 1).sum())}
    # P6-15
    out["P6-15_dataDateByProject"] = {k: [ser(x) for x in sorted(g["Data Date"].unique())] for k, g in a.groupby("Project")}
    # P6-16
    c40 = a["Calendar Hrs/Week"] != 40
    out["P6-16_calendarNot40"] = {**cnt(c40), "values": {str(k): int(v) for k, v in a["Calendar Hrs/Week"].value_counts().items()},
                                  "byTeam": {t: int(len(g)) for t, g in a[c40].groupby("Team")}}
    # P6-17 back-charge
    bc = a.Team.isin(EXCL_TEAMS)
    out["P6-17_backCharge607_655"] = {"rows": int(bc.sum()), **{k: r2(v) for k, v in hrs(a[bc]).items()},
                                      "shareBudget": r2(B[bc].sum() / B.sum(), 5), "shareActual": r2(A[bc].sum() / A.sum(), 5), "shareRemaining": r2(R[bc].sum() / R.sum(), 5),
                                      "byTeam": {t: dict(rows=int(len(g)), **hrs(g)) for t, g in a[bc].groupby("Team")},
                                      "completed_byTeam": {t: dict(rows=int(len(g)), **hrs(g)) for t, g in a[bc & (a.Status == "Completed")].groupby("Team")}}
    # P6-18 slippage
    pf = a["Planned Finish"]
    sl = (rf - pf)
    msk = rem_pos & rf.notna()
    out["P6-18_slippage"] = {"rowsWithRemaining": int(msk.sum()), "slipGT0days": int((sl[msk] > 0.5).sum()), "slipLT0days": int((sl[msk] < -0.5).sum()),
                             "medianDays": r2(sl[msk].median(), 2), "hoursWeightedMeanDays": r2((sl * R)[msk].sum() / R[msk].sum(), 2),
                             "maxDays": r2(sl[msk].max(), 2), "minDays": r2(sl[msk].min(), 2)}
    # P6-19 largest
    rp = R[rem_pos]
    thr = rp.quantile(0.99)
    top = rem_pos & (R >= thr)
    dur = (rf - rs)
    out["P6-19_largest"] = {"p99RemainingThreshold": r2(thr), "rows": int(top.sum()), "remaining": r2(R[top].sum()), "shareOfRemaining": r2(R[top].sum() / R.sum(), 4),
                            "maxRemaining": r2(R.max(), 4), "remainingDurationDaysP99": r2(dur[rem_pos].quantile(0.99), 2), "remainingDurationDaysMax": r2(dur[rem_pos].max(), 2)}
    # P6-20
    out["P6-20_statusInconsistentWithinTask"] = int((a.groupby("task_id").Status.nunique() > 1).sum())
    # P6-21 rate needed vs recent (history: counted hulls, last 26 weeks ending at HistEnd = max Period Start)
    hist_end = hist["Period Start"].max()
    hh = hist[hist.Project.isin(INCLUDE_LIST) & (hist["Period Start"] > hist_end - 182)]
    hh_dd = hist[hist.Project.isin(INCLUDE_LIST) & (hist["Period Start"] > math.floor(dd) - 182) & (hist["Period Start"] <= dd)]
    rows = []
    for t, g in a[is6 & inproj & rem_pos].groupby("Team"):
        rem = g["Remaining Hrs"].sum()
        weeks = max(1.0, (g["Remaining Finish"].max() - plan_start) / 7)
        need = rem / weeks
        rec = hh[hh.Team == t]["Actual Hrs"].sum() / 26
        rec_dd = hh_dd[hh_dd.Team == t]["Actual Hrs"].sum() / 26
        rows.append((t, need, rec, rec_dd))
    out["P6-21_rateNeededVsRecent"] = {
        "definition": "need = team remaining (6*, S.040-S.042) / max(1, weeks from plan start to its latest Remaining Finish); recent = sum of counted-hull history with Period Start > HistEnd-182 / 26 (workbook style); recentDD = same window ending at the data date",
        "histEnd": ser(hist_end), "teams": len(rows),
        "needGTrecent": sorted(t for t, n, r, _ in rows if n > r), "needGT1_5xRecent": sorted(t for t, n, r, _ in rows if n > 1.5 * r),
        "noRecentHistory": sorted(t for t, n, r, _ in rows if r <= 0),
        "needGTrecentDD": sorted(t for t, n, r, rd in rows if n > rd)}
    # misc
    out["remainingWithBlankRemainingFinish"] = cnt(rem_pos & rf.isna())
    out["remainingStartMinusDataDateDays_top"] = {str(r2(k, 3)): int(v) for k, v in (rs - dd).value_counts().head(5).items()}
    out["earlyDatesBlankButRemainingDatesSet"] = int((a["Early Start"].isna() & rs.notna()).sum())
    out["remaining600s_projList"] = r2(R[is6 & inproj].sum(), 4)
    return out


# ---- history checks ---------------------------------------------------------------------
def weekly_grid(h):
    ps = sorted(h["Period Start"].unique())
    return list(np.arange(ps[0], ps[-1] + 1, 7.0))


def checks_hist(h, dd):
    h = h.copy()
    out = {}
    hist_end = h["Period Start"].max()
    is6 = h.Team.str.startswith("6")
    neg = h["Actual Hrs"] < 0
    out["H-01_negative"] = {"rows": int(neg.sum()), "hours": r2(h["Actual Hrs"][neg].sum()), "min": r2(h["Actual Hrs"].min()),
                            "rows6": int((neg & is6).sum()), "hours6": r2(h["Actual Hrs"][neg & is6].sum()),
                            "rows7": int((neg & ~is6).sum()), "hours7": r2(h["Actual Hrs"][neg & ~is6].sum()),
                            "byProject": {k: {"rows": int(len(g)), "hours": r2(g["Actual Hrs"].sum())} for k, g in h[neg].groupby("Project")},
                            "countedHulls": {"rows": int((neg & h.Project.isin(INCLUDE_LIST)).sum()), "hours": r2(h["Actual Hrs"][neg & h.Project.isin(INCLUDE_LIST)].sum())},
                            "zeroHourRows": int((h["Actual Hrs"] == 0).sum())}
    after = h["Period Start"] > dd
    out["H-02_afterDataDate"] = {"dataDate": ser(dd), "periods": [iso(x) for x in sorted(h[after]["Period Start"].unique())],
                                 "rows": int(after.sum()), "hours": r2(h["Actual Hrs"][after].sum()), "rows6": int((after & is6).sum()), "hours6": r2(h["Actual Hrs"][after & is6].sum()),
                                 "byProject": {k: {"rows": int(len(g)), "hours": r2(g["Actual Hrs"].sum())} for k, g in h[after].groupby("Project")},
                                 "periodContainingDataDate": iso(h[(h["Period Start"] <= dd) & (h["Period End"] >= math.floor(dd))]["Period Start"].min())}
    grid = weekly_grid(h)
    have = set(h["Period Start"].unique())
    wd = h["Period Start"].map(lambda s: serial_to_date(s).weekday())
    span = h["Period End"] - h["Period Start"]
    name_ok = h["Period Name"] == h["Period Start"].map(lambda s: serial_to_date(s).strftime("%Y-%m-%d"))
    out["H-03_calendar"] = {"firstPeriod": iso(grid[0]), "lastPeriod": iso(grid[-1]), "expectedWeeks": len(grid), "presentWeeks": len(have),
                            "missingWeeks": [iso(x) for x in grid if x not in have], "startNotMonday": int((wd != 0).sum()),
                            "endMinusStartNot6": int((span != 6).sum()), "periodNameNotEqualStartISO": int((~name_ok).sum()),
                            "periodNameFormat": "YYYY-MM-DD text (== Period Start)", "timeOfDayNonZero": int(((h["Period Start"] % 1) != 0).sum() + ((h["Period End"] % 1) != 0).sum())}
    # H-04 non-counted hulls last 26 weeks (workbook window: Period Start > HistEnd-182)
    rec = h["Period Start"] > hist_end - 182
    notc = ~h.Project.isin(INCLUDE_LIST)
    out["H-04_notCounted"] = {"histEnd": ser(hist_end), "windowStartExclusive": ser(hist_end - 182),
                              "hours6_last26": r2(h["Actual Hrs"][rec & notc & is6].sum()), "hoursAll_last26": r2(h["Actual Hrs"][rec & notc].sum()),
                              "byProject6_last26": {k: r2(g["Actual Hrs"].sum()) for k, g in h[rec & notc & is6].groupby("Project")},
                              "hours6_allTime_notCounted": r2(h["Actual Hrs"][notc & is6].sum())}
    # exact-duplicate detection between projects
    K = ["Period Start", "Team", "Actual Hrs", "Activities Worked"]
    keys = {p: set(map(tuple, g[K].values)) for p, g in h.groupby("Project")}
    dup = []
    for p, kp in keys.items():
        best = max(((q, len(kp & kq)) for q, kq in keys.items() if q != p), key=lambda t: t[1])
        sub = [q for q, kq in keys.items() if q != p and kp and kp <= kq]
        dup.append({"project": p, "rows": len(kp), "bestMatch": best[0], "rowsMatched": best[1], "share": r2(best[1] / len(kp), 4),
                    "fullySubsumedBy": sorted(sub)})
    out["H-04_exactDuplicates"] = sorted(dup, key=lambda e: -e["share"])
    # T.120 vs S.040 effect on capacity
    def best13(hdf):
        x = hdf[hdf.Project.isin(INCLUDE_LIST_) & hdf.Team.str.startswith("6")]
        w = x.groupby("Period Start")["Actual Hrs"].sum()
        return w
    # H-05 spike and reversal (per project x team series, counted hulls, 6*)
    series_events = spike_reversal(h[h.Project.isin(INCLUDE_LIST) & is6], ["Project", "Team"], grid)
    team_events = spike_reversal(h[h.Project.isin(INCLUDE_LIST) & is6].groupby(["Team", "Period Start"], as_index=False)["Actual Hrs"].sum().assign(Project="ALL"), ["Project", "Team"], grid)
    out["H-05_spikeReversal"] = {"definition": "weekly series (missing weeks=0); spike: v > 2 x median(previous 13 weeks) and median > 0; reversal: a value <= -0.5 x (v - median) within the next 2 weeks",
                                 "perProjectTeam_countedHulls6": series_events, "perTeam_sumCountedHulls6": team_events}
    # H-06 roll-up codes
    four = h.Team.str.len() == 4
    out["H-06_rollupCodes"] = {"rows": int(four.sum()), "hours": r2(h["Actual Hrs"][four].sum()), "codes": sorted(h[four].Team.unique()),
                               "countedHulls_rows": int((four & h.Project.isin(INCLUDE_LIST)).sum()), "countedHulls_hours": r2(h["Actual Hrs"][four & h.Project.isin(INCLUDE_LIST)].sum())}
    # H-07 hours per activity worked
    pos = h["Actual Hrs"] > 0
    hpa = (h["Actual Hrs"] / h["Activities Worked"])[pos]
    lg = np.log(hpa)
    out_rows = 0
    for t, g in lg.groupby(h.Team[pos]):
        med = g.median()
        mad = (g - med).abs().median()
        if mad == 0 or len(g) < 10:
            continue
        z = 0.6745 * (g - med) / mad
        out_rows += int((z.abs() > 3.5).sum())
    out["H-07_hoursPerActivity"] = {"rowsPositive": int(pos.sum()), "p50": r2(hpa.median()), "p90": r2(hpa.quantile(0.9)), "p99": r2(hpa.quantile(0.99)), "max": r2(hpa.max()),
                                    "activitiesWorkedMin": int(h["Activities Worked"].min()), "activitiesWorkedMax": int(h["Activities Worked"].max()),
                                    "outliers_logModZ_gt3_5_perTeam": out_rows,
                                    "rowsGT100hPerActivity": int((hpa > 100).sum()), "rowsGT200hPerActivity": int((hpa > 200).sum())}
    # project group
    out["projectGroup"] = {k: sorted(g.Project.unique()) if k == "In Scope" else len(g.Project.unique()) for k, g in h.groupby("Project Group")}
    return out


def spike_reversal(df, keys, grid):
    events = hrs_sp = hrs_rev = 0
    spikes = 0
    gidx = {v: i for i, v in enumerate(grid)}
    for k, g in df.groupby(keys):
        v = np.zeros(len(grid))
        for ps, x in zip(g["Period Start"], g["Actual Hrs"]):
            v[gidx[ps]] += x
        for i in range(13, len(v)):
            med = np.median(v[i - 13:i])
            if med > 0 and v[i] > 2 * med:
                spikes += 1
                nxt = v[i + 1:i + 3]
                rev = nxt[nxt <= -0.5 * (v[i] - med)]
                if len(rev):
                    events += 1
                    hrs_sp += v[i]
                    hrs_rev += rev.sum()
    return {"spikes": spikes, "spikeThenReversal": events, "spikeHours": r2(hrs_sp), "reversalHours": r2(hrs_rev)}


INCLUDE_LIST_ = INCLUDE_LIST


def capacity_effect(h):
    """Reproduce the workbook's Best-13 / Recent-26 capacity basis and show the T.120/T.121 effect."""
    hist_end = h["Period Start"].max()
    grid = list(np.arange(hist_end - 7 * 103, hist_end + 1, 7.0))
    def weekly(lst):
        x = h[h.Project.isin(lst) & h.Team.str.startswith("6")]
        w = x.groupby("Period Start")["Actual Hrs"].sum()
        return np.array([w.get(g, 0.0) for g in grid])
    res = {}
    for label, lst in [("workbookIncludeList", INCLUDE_LIST), ("withoutT120_T121", [p for p in INCLUDE_LIST if p not in ("T.120", "T.121")]),
                       ("withoutT120_T121_ST02", [p for p in INCLUDE_LIST if p not in ("T.120", "T.121", "ST02")])]:
        v = weekly(lst)
        recent = v[-26:].mean()
        roll = [v[i - 12:i + 1].mean() for i in range(12, len(v))]
        bi = int(np.argmax(roll))
        res[label] = {"recent26": r2(recent), "best13_anyWindow": r2(max(roll)), "best13_windowEnds": iso(grid[bi + 12])}
    res["grid"] = {"first": iso(grid[0]), "last": iso(grid[-1]), "weeks": len(grid)}
    return res


def projects_section(a, h):
    out = []
    names = sorted(set(a.Project) | set(h.Project))
    for p in names:
        c, suf, cp, rule = canon(p)
        ga, gh = a[a.Project == p], h[h.Project == p]
        out.append({"project": p, "canonical": c, "suffix": suf, "isCopy": cp, "rule": rule,
                    "countedInWorkbook": p in INCLUDE_LIST, "inScopeGroup": bool((gh["Project Group"] == "In Scope").any()) if len(gh) else None,
                    "assignments": {"rows": int(len(ga)), **hrs(ga)} if len(ga) else None,
                    "history": {"rows": int(len(gh)), "hours": r2(gh["Actual Hrs"].sum()), "hours6": r2(gh[gh.Team.str.startswith("6")]["Actual Hrs"].sum()),
                                "firstPeriod": iso(gh["Period Start"].min()), "lastPeriod": iso(gh["Period Start"].max())} if len(gh) else None})
    coll = collections.defaultdict(list)
    for e in out:
        coll[e["canonical"]].append(e["project"])
    nocopy = collections.defaultdict(list)
    for e in out:
        if not e["isCopy"]:
            nocopy[e["canonical"]].append(e["project"])
    return {"projects": out, "canonicalGroups": {k: v for k, v in coll.items()},
            "collisionsAmongNonCopies": {k: v for k, v in nocopy.items() if len(v) > 1}}


def main():
    d = load_all()
    hq2, q2 = d["Query2"]
    hq3, q3 = d["Query3"]
    hpd, p6d = d["P6_Data"]
    hph, p6h = d["P6_History"]
    dd = float(p6d["Data Date"].max())
    res = {
        "meta": {"generatedBy": "tools/research/B/analyze.py", "note": "aggregates only; no data rows",
                 "sources": {"Query2": "Rebalancing Dataset Queries.xlsx!Query2", "Query3": "Rebalancing Dataset Queries.xlsx!Query3",
                             "P6_Data": "Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx!P6_Data",
                             "P6_History": "Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx!P6_History"}},
        "sheets": {k: {"header": h, "headerRow": 1, "dataRows": len(df), "lastRow": int(df._row.max()),
                       "excelTableName": {"Query2": "Query2", "P6_Data": "Query2", "Query3": "Query3", "P6_History": "Query3"}[k]}
                   for k, (h, df) in d.items()},
        "cellTypes": xml_cell_types.census(),
        "sortOrder": {"Query2": sort_order_ok(q2, ["Project", "Team", "Activity ID"]), "P6_Data": sort_order_ok(p6d, ["Project", "Team", "Activity ID"])},
        "diffAssignments": diff_assign(q2, p6d, hq2),
        "diffHistory": diff_hist(q3, p6h),
        "profiles": {"Query2": profile(q2, hq2), "P6_Data": profile(p6d, hpd), "Query3": profile(q3, hq3), "P6_History": profile(p6h, hph)},
        "wbs": {"P6_Data": wbs_section(p6d), "Query2": wbs_section(q2)},
        "projects": projects_section(pd.concat([p6d, q2]).drop_duplicates("taskrsrc_id"), p6h),
        "projectsPerSheet": {k: {p: int(n) for p, n in df.Project.value_counts().sort_index().items()} for k, (h, df) in d.items()},
        "teams": team_facts(p6d, p6h),
        "checksAssignments": {"P6_Data": checks_assign(p6d, p6h), "Query2": checks_assign(q2, q3)},
        "checksHistory": {"P6_History": checks_hist(p6h, dd), "Query3": checks_hist(q3, dd)},
        "capacityBasis": {"P6_History": capacity_effect(p6h), "Query3": capacity_effect(q3)},
    }
    # history project list for Query3 too
    res["projectsQuery3"] = projects_section(q2, q3)["projects"]
    ca, ch, cb = res["checksAssignments"]["P6_Data"], res["checksHistory"]["P6_History"], res["capacityBasis"]["P6_History"]
    res["keyFacts"] = {
        "note": "values the Manhour Rebalancing workbook shows (Results 'Data checks', Inputs D17, Capacity C6/D6) reproduced from P6_Data/P6_History",
        "p6DataRows": len(p6d), "p6HistoryRows": len(p6h), "query2Rows": len(q2), "query3Rows": len(q3),
        "dataDateSerial": dd, "dataDateIso": iso(dd),
        "remaining600s_S040_S042": ca["remaining600s_projList"],
        "historicalOverrun_completed600s_excl607_655": ca["P6-01"]["historicalOverrun_completed6xx_excl607_655"],
        "shareFirstWeek_RFbeforePlanStartPlus7": ca["P6-07_overdueStacked"]["share_RFbeforePlanStartPlus7"],
        "historyWeeksAfterDataDate": len(ch["H-02_afterDataDate"]["periods"]),
        "history600sNegativeRows": ch["H-01_negative"]["rows6"],
        "history600sHoursLast26wNotCounted": ch["H-04_notCounted"]["hours6_last26"],
        "capacityRecent26": cb["workbookIncludeList"]["recent26"], "capacityBest13": cb["workbookIncludeList"]["best13_anyWindow"],
        "capacityBest13_withoutT120_T121": cb["withoutT120_T121"]["best13_anyWindow"],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(res, f, indent=1, ensure_ascii=False, default=lambda o: o.item() if hasattr(o, "item") else str(o))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
