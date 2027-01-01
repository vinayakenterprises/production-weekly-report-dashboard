// The API groups data into Monday–Sunday weeks; the dashboard shows Sunday–Saturday.
// Each API week is split into its Mon–Sat part and its Sunday, and the Sunday is
// merged into the week that follows.
//
// Day-level figures move exactly. Operator figures only exist as weekly totals, so
// when several operators share a Sunday issue, each one's share is estimated, never
// exceeding that operator's total for the API week.
import { addDaysToStr } from "./dashboardUtils";

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

const num = (value) => Number(value) || 0;
const round2 = (value) => Number(value.toFixed(2));
const sameName = (a, b) =>
  String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const isMonday = (dateStr) => new Date(`${dateStr}T12:00:00`).getDay() === 1;

// True when an API day label ("27 Dec", "Dec 27") refers to the YYYY-MM-DD date
const isLabelForDate = (label, dateStr) => {
  if (!label) return false;
  const [, month, day] = dateStr.split("-").map(Number);
  const parts = label.trim().toLowerCase().split(/\s+/);
  return (
    parts.includes(MONTHS[month - 1]) && parts.some((p) => Number(p) === day)
  );
};

// Splits a whole number between operators in proportion to their caps.
// With `atLeastOne`, everyone gets one before the rest is shared out.
const splitCount = (total, caps, atLeastOne = false) => {
  const shares = caps.map(() => 0);
  const capTotal = caps.reduce((sum, cap) => sum + cap, 0);
  let left = Math.min(total, capTotal);
  if (atLeastOne) {
    caps.forEach((cap, i) => {
      if (left > 0 && cap > 0) {
        shares[i] = 1;
        left -= 1;
      }
    });
  }
  while (left > 0) {
    let best = -1;
    let bestGap = -Infinity;
    caps.forEach((cap, i) => {
      const gap = (total * cap) / capTotal - shares[i];
      if (shares[i] < cap && gap > bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    if (best === -1) break;
    shares[best] += 1;
    left -= 1;
  }
  return shares;
};

// Splits hours by weight, passing anything above an operator's cap to the others
const splitHours = (total, weights, caps) => {
  const shares = caps.map(() => 0);
  let left = total;
  for (let pass = 0; pass <= caps.length && left > 0.001; pass++) {
    const open = caps.map((cap, i) => cap - shares[i] > 0.001);
    const weightTotal = weights.reduce((s, w, i) => s + (open[i] ? w : 0), 0);
    if (weightTotal === 0) break;
    const amount = left;
    caps.forEach((cap, i) => {
      if (!open[i]) return;
      const add = Math.min((amount * weights[i]) / weightTotal, cap - shares[i]);
      shares[i] += add;
      left -= add;
    });
  }
  return shares;
};

const findOrAddOperator = (list, name, empty) => {
  let entry = list.find((op) => sameName(op.name, name));
  if (!entry) {
    entry = { name, ...empty };
    list.push(entry);
  }
  return entry;
};

const emptyMatrixOp = () => ({
  total: 0,
  hoursLost: 0,
  breakdown: {},
  hoursLostByIssue: {},
  shiftsWorked: { Day: 0, Night: 0, total: 0 },
});

const cloneMatrixOp = (op) => ({
  ...op,
  breakdown: { ...op.breakdown },
  hoursLostByIssue: op.hoursLostByIssue && { ...op.hoursLostByIssue },
  shiftsWorked: { Day: 0, Night: 0, total: 0, ...op.shiftsWorked },
});

// Moves the Sunday share of each operator's figures from `rest` to `sunday`
const moveOperatorFigures = (rest, sunday, day, roster) => {
  const moveHours = (from, issueName, hours) => {
    if (!hours) return;
    const to = findOrAddOperator(
      sunday.operatorMatrix,
      from.name,
      emptyMatrixOp(),
    );
    from.hoursLost = round2(num(from.hoursLost) - hours);
    if (from.hoursLostByIssue) {
      from.hoursLostByIssue[issueName] = round2(
        num(from.hoursLostByIssue[issueName]) - hours,
      );
    }
    to.hoursLost = round2(to.hoursLost + hours);
    to.hoursLostByIssue[issueName] = round2(
      num(to.hoursLostByIssue[issueName]) + hours,
    );
  };
  const hourCap = (op, issueName) =>
    op.hoursLostByIssue
      ? num(op.hoursLostByIssue[issueName])
      : num(op.hoursLost);
  const pickOperators = (list, names) =>
    list.filter((op) => (names || []).some((name) => sameName(name, op.name)));

  (day?.issues || []).forEach((issue) => {
    const ops = pickOperators(rest.operatorMatrix, issue.operators);
    const counts = splitCount(
      num(issue.occurrences),
      ops.map((op) => num(op.breakdown[issue.name])),
      true,
    );
    const netHours = num(
      issue.netProductionHoursLost ?? issue.productionHoursLost,
    );
    const hours = splitHours(
      netHours,
      counts.map((count) => count || 1),
      ops.map((op) => hourCap(op, issue.name)),
    );
    ops.forEach((from, i) => {
      moveHours(from, issue.name, hours[i]);
      if (!counts[i]) return;
      const to = findOrAddOperator(
        sunday.operatorMatrix,
        from.name,
        emptyMatrixOp(),
      );
      from.breakdown[issue.name] -= counts[i];
      from.total = num(from.total) - counts[i];
      to.breakdown[issue.name] = num(to.breakdown[issue.name]) + counts[i];
      to.total += counts[i];
    });

    const cutOps = pickOperators(rest.operatorCuts, issue.operators);
    splitCount(
      num(issue.cuts),
      cutOps.map((op) => num(op.cuts)),
    ).forEach((cuts, i) => {
      if (!cuts) return;
      cutOps[i].cuts -= cuts;
      findOrAddOperator(sunday.operatorCuts, cutOps[i].name, {
        cuts: 0,
      }).cuts += cuts;
    });
  });

  // Secondary issue hours are listed per day with the operators involved
  (day?.secondaryIssues || []).forEach((item) => {
    const ops = pickOperators(rest.operatorMatrix, item.operators);
    splitHours(
      num(item.secondaryHoursLost ?? item.hours),
      ops.map(() => 1),
      ops.map((op) => hourCap(op, item.name)),
    ).forEach((hours, i) => moveHours(ops[i], item.name, hours));
  });

  (roster?.operators || []).forEach((rosterOp) => {
    const from = rest.operatorMatrix.find((op) =>
      sameName(op.name, rosterOp.name),
    );
    if (!from) return;
    const to = findOrAddOperator(
      sunday.operatorMatrix,
      from.name,
      emptyMatrixOp(),
    );
    [rosterOp.shifts || []].flat().forEach((shift) => {
      const key = /night/i.test(shift) ? "Night" : "Day";
      [key, "total"].forEach((k) => {
        from.shiftsWorked[k] = Math.max(0, num(from.shiftsWorked[k]) - 1);
        to.shiftsWorked[k] += 1;
      });
    });
  });
};

const DAILY_FIELDS = [
  "dailyIssueBreakdown",
  "dailyOperatorShifts",
  "dailyBundles",
];
const TOTAL_FIELDS = ["totalCuts", "totalBundlePlanned", "totalBundleActual"];

// Splits one Monday–Sunday API week into { rest: Mon–Sat, sunday }.
// `sunday` is null when nothing has been recorded for that day.
const splitApiWeek = (w) => {
  const sundayStr = addDaysToStr(w.week, 6);
  const rest = {
    week: addDaysToStr(w.week, -1),
    operatorMatrix: (w.operatorMatrix || []).map(cloneMatrixOp),
    operatorCuts: (w.operatorCuts || []).map((op) => ({ ...op })),
  };
  const sunday = { week: sundayStr, operatorMatrix: [], operatorCuts: [] };

  DAILY_FIELDS.forEach((field) => {
    const isSunday = (r) => isLabelForDate(r.date, sundayStr);
    rest[field] = (w[field] || []).filter((r) => !isSunday(r));
    sunday[field] = (w[field] || []).filter(isSunday);
  });

  const day = sunday.dailyIssueBreakdown[0];
  const bundles = sunday.dailyBundles[0];
  const sundayTotals = {
    totalCuts: (day?.issues || []).reduce((sum, i) => sum + num(i.cuts), 0),
    totalBundlePlanned: num(day?.bundlePlanned ?? bundles?.bundlePlanned),
    totalBundleActual: num(day?.bundleActual ?? bundles?.bundleActual),
  };
  TOTAL_FIELDS.forEach((field) => {
    if (typeof w[field] !== "number") return;
    sunday[field] = Math.min(w[field], sundayTotals[field]);
    rest[field] = w[field] - sunday[field];
  });

  moveOperatorFigures(rest, sunday, day, sunday.dailyOperatorShifts[0]);

  const hasSunday = DAILY_FIELDS.some((field) => sunday[field].length > 0);
  return { rest, sunday: hasSunday ? sunday : null };
};

const mergeWeeks = (a, b) => {
  const merged = { ...a };
  DAILY_FIELDS.forEach((field) => {
    merged[field] = [...(a[field] || []), ...(b[field] || [])];
  });
  TOTAL_FIELDS.forEach((field) => {
    if (typeof a[field] === "number" || typeof b[field] === "number") {
      merged[field] = num(a[field]) + num(b[field]);
    }
  });
  // The dashboard adds up repeated operator entries by name
  merged.operatorMatrix = [...(a.operatorMatrix || []), ...(b.operatorMatrix || [])];
  merged.operatorCuts = [...(a.operatorCuts || []), ...(b.operatorCuts || [])];
  return merged;
};

// Converts Monday-based API weeks to Sunday–Saturday weeks, sorted by start date.
// Weeks that don't start on a Monday are kept as they are, so this becomes a no-op
// if the API switches to Sunday-based weeks.
export const regroupWeeksFromSunday = (apiWeeks) => {
  const byStart = new Map();
  const add = (w) => {
    const existing = byStart.get(w.week);
    byStart.set(w.week, existing ? mergeWeeks(existing, w) : w);
  };

  (apiWeeks || []).forEach((w) => {
    if (!w.week) return;
    if (!isMonday(w.week)) {
      add(w);
      return;
    }
    const { rest, sunday } = splitApiWeek(w);
    add(rest);
    if (sunday) add(sunday);
  });

  return [...byStart.values()].sort((a, b) => a.week.localeCompare(b.week));
};
