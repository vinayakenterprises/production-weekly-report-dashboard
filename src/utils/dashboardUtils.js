// Utility functions for Production Dashboard

// Converts decimal hours (32.72) back to human-readable strings (32h 43m)
export const formatTime = (decimalHours) => {
  if (!decimalHours) return "0m";
  const hours = Math.floor(decimalHours);
  const minutes = Math.round((decimalHours - hours) * 60);
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
};

// Formats YYYY-MM-DD week strings into readable formats (e.g. "Jun 29, 2026")
export const formatWeekDate = (dateStr) => {
  if (!dateStr) return "";
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day);
  if (isNaN(d.getTime())) return dateStr;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

// Format single ISO date YYYY-MM-DD into "Jun 29, 2026"
export const formatIsoDateLabel = (isoStr) => {
  if (!isoStr) return "";
  const parts = isoStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return isoStr;
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day);
  if (isNaN(d.getTime())) return isoStr;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

// Format Date Range Label
export const formatDateRangeLabel = (startStr, endStr) => {
  if (!startStr && !endStr) return "All Available Dates";
  if (startStr && !endStr) return `From ${formatIsoDateLabel(startStr)}`;
  if (!startStr && endStr) return `Until ${formatIsoDateLabel(endStr)}`;
  if (startStr === endStr) return formatIsoDateLabel(startStr);
  return `${formatIsoDateLabel(startStr)} – ${formatIsoDateLabel(endStr)}`;
};

// Splits a combined fault category and specific cause string (e.g. "Category (Cause)")
export const splitFaultName = (fullName) => {
  if (!fullName) return { category: "Unspecified", cause: "-" };
  const matches = fullName.match(/^([^(]+)(?:\(([^)]+)\))?$/);
  if (!matches) return { category: fullName, cause: "-" };
  const category = matches[1].trim();
  const cause = matches[2] ? matches[2].trim() : "";
  return { category, cause };
};

// Map raw issue name to clean main issue name
export const getCleanMainIssue = (fullName) => {
  if (!fullName) return "";
  return fullName;
};

// True for the synthetic bucket the API emits when Mill Daily Data reports
// lost hours for a day but no logged row can be attributed to a cause.
export const isUnattributedIssue = (name) =>
  !!name && name.startsWith("Unattributed");

// True for any issue related to Ingot Unavailable (hidden from issues and excluded from hours lost)
export const isIngotUnavailableIssue = (name) => {
  if (!name || typeof name !== "string") return false;
  const clean = name.trim().toLowerCase().replace(/\s+/g, " ");
  return (
    clean.includes("ingot unavailable") ||
    clean.includes("ingot not available") ||
    (clean.includes("ingot") && clean.includes("unavail"))
  );
};

// Removes Ingot Unavailable entries from a comma-separated issue name string
const stripIngotUnavailableNames = (rawName) => {
  if (!rawName || typeof rawName !== "string") return "";
  return rawName
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !isIngotUnavailableIssue(part))
    .join(", ");
};

// Filters Ingot Unavailable (primary or secondary) out of a daily breakdown record
// and deducts its hours lost from the day's total productionHoursLost.
export const filterIngotUnavailableFromDay = (record) => {
  const rawIssues = Array.isArray(record?.issues) ? record.issues : [];
  const rawDaySecondaryIssues = Array.isArray(record?.secondaryIssues)
    ? record.secondaryIssues
    : [];
  const rawDaySecondaryFaced =
    record?.secondaryIssueFaced ??
    record?.["Secondary Issue_Faced"] ??
    record?.["Seconday Issue_Faced"] ??
    record?.secondary_issue_faced ??
    record?.secondaryIssue ??
    "";
  const rawDaySecondaryHours =
    Number(
      record?.secondaryProductionHoursLost ??
        record?.["Secondary production_hr_lost"] ??
        record?.["secondary_production_hr_lost"] ??
        record?.secondaryHoursLost ??
        0,
    ) || 0;
  const rawDayTotalHours = Number(record?.productionHoursLost) || 0;

  let excludedHours = 0;
  let excludedCuts = 0;
  const filteredIssues = [];

  rawIssues.forEach((issue) => {
    if (!issue || typeof issue !== "object") return;

    const secInfo = getSecondaryIssueInfo(issue);
    const hasSecArray =
      Array.isArray(issue.secondaryIssues) && issue.secondaryIssues.length > 0;

    if (isIngotUnavailableIssue(issue.name)) {
      const issueHours = Number(issue.productionHoursLost) || 0;
      const issueCuts = Number(issue.cuts) || 0;
      let promotedHours = 0;
      let promotedCuts = 0;

      // Preserve any non-Ingot-Unavailable secondary issues nested under this primary issue
      if (hasSecArray) {
        issue.secondaryIssues.forEach((item) => {
          const itemName = item?.name || item?.issue || "";
          if (!itemName || isIngotUnavailableIssue(itemName)) return;
          const itemHours =
            Number(
              item.hours ?? item.secondaryHoursLost ?? item.hoursLost ?? 0,
            ) || 0;
          const itemCuts = Number(item.cuts ?? item.cut ?? 0) || 0;
          promotedHours += itemHours;
          promotedCuts += itemCuts;
          filteredIssues.push({
            ...item,
            name: itemName,
            productionHoursLost: Number(itemHours.toFixed(2)),
            netProductionHoursLost: Number(itemHours.toFixed(2)),
            occurrences: item.occurrences ?? item.occurrence ?? 1,
            cuts: itemCuts,
            operators: Array.isArray(item.operators)
              ? item.operators
              : item.operator
                ? [item.operator]
                : Array.isArray(issue.operators)
                  ? issue.operators
                  : [],
            shifts: Array.isArray(item.shifts)
              ? item.shifts
              : item.shift
                ? [item.shift]
                : Array.isArray(issue.shifts)
                  ? issue.shifts
                  : [],
          });
        });
      } else if (
        secInfo.name &&
        !isIngotUnavailableIssue(secInfo.name) &&
        secInfo.hoursLost > 0
      ) {
        promotedHours += secInfo.hoursLost;
        filteredIssues.push({
          name: stripIngotUnavailableNames(secInfo.name) || secInfo.name,
          productionHoursLost: Number(secInfo.hoursLost.toFixed(2)),
          netProductionHoursLost: Number(secInfo.hoursLost.toFixed(2)),
          occurrences: 1,
          cuts: 0,
          operators: secInfo.operators || [],
          shifts: secInfo.shifts || [],
        });
      }

      excludedHours += Math.max(0, issueHours - promotedHours);
      excludedCuts += Math.max(0, issueCuts - promotedCuts);
      return;
    }

    // Primary issue is NOT Ingot Unavailable; check its secondary issues
    if (hasSecArray) {
      const keptSecItems = [];
      let removedSecHours = 0;
      let hasRemoved = false;

      issue.secondaryIssues.forEach((item) => {
        const itemName = item?.name || item?.issue || "";
        if (isIngotUnavailableIssue(itemName)) {
          hasRemoved = true;
          removedSecHours +=
            Number(
              item.hours ?? item.secondaryHoursLost ?? item.hoursLost ?? 0,
            ) || 0;
        } else {
          keptSecItems.push(item);
        }
      });

      if (!hasRemoved) {
        filteredIssues.push(issue);
        return;
      }

      excludedHours += removedSecHours;

      const newProdHours = Math.max(
        0,
        Number(((Number(issue.productionHoursLost) || 0) - removedSecHours).toFixed(2)),
      );
      const newSecHours = Math.max(
        0,
        Number((secInfo.hoursLost - removedSecHours).toFixed(2)),
      );
      const newNetHours =
        issue.netProductionHoursLost !== undefined
          ? Math.max(0, Number((Number(issue.netProductionHoursLost) || 0).toFixed(2)))
          : Math.max(0, Number((newProdHours - newSecHours).toFixed(2)));
      const newCuts = Number(issue.cuts) || 0;

      if (newProdHours === 0 && keptSecItems.length === 0 && newCuts === 0) {
        return;
      }

      const cleanSecName = keptSecItems
        .map((i) => i?.name || i?.issue || "")
        .filter(Boolean)
        .join(", ");

      filteredIssues.push({
        ...issue,
        productionHoursLost: newProdHours,
        netProductionHoursLost: newNetHours,
        cuts: newCuts,
        secondaryIssues: keptSecItems,
        secondaryHoursLost: newSecHours,
        secondaryProductionHoursLost: newSecHours,
        secondaryHours: newSecHours,
        "Secondary production_hr_lost": newSecHours,
        secondary_production_hr_lost: newSecHours,
        secondaryIssueFaced: cleanSecName,
        "Secondary Issue_Faced": cleanSecName,
        "Seconday Issue_Faced": cleanSecName,
        secondaryIssue: cleanSecName,
        secondary_issue_faced: cleanSecName,
        secondary_issue: cleanSecName,
      });
      return;
    }

    // Fallback when secondaryIssues array is absent and only string/hour fields exist
    if (secInfo.name && isIngotUnavailableIssue(secInfo.name)) {
      const cleanedSecName = stripIngotUnavailableNames(secInfo.name);
      if (!cleanedSecName) {
        const removedSecHours = secInfo.hoursLost;
        excludedHours += removedSecHours;
        const newProdHours = Math.max(
          0,
          Number(((Number(issue.productionHoursLost) || 0) - removedSecHours).toFixed(2)),
        );
        if (newProdHours === 0 && (Number(issue.cuts) || 0) === 0) {
          return;
        }
        filteredIssues.push({
          ...issue,
          productionHoursLost: newProdHours,
          netProductionHoursLost: newProdHours,
          secondaryHoursLost: 0,
          secondaryProductionHoursLost: 0,
          secondaryHours: 0,
          "Secondary production_hr_lost": 0,
          secondary_production_hr_lost: 0,
          secondaryIssueFaced: "",
          "Secondary Issue_Faced": "",
          "Seconday Issue_Faced": "",
          secondaryIssue: "",
          secondary_issue_faced: "",
          secondary_issue: "",
        });
        return;
      }

      filteredIssues.push({
        ...issue,
        secondaryIssueFaced: cleanedSecName,
        "Secondary Issue_Faced": cleanedSecName,
        "Seconday Issue_Faced": cleanedSecName,
        secondaryIssue: cleanedSecName,
        secondary_issue_faced: cleanedSecName,
        secondary_issue: cleanedSecName,
      });
      return;
    }

    filteredIssues.push(issue);
  });

  // Filter day-level secondary issues
  let filteredDaySecondaryIssues = rawDaySecondaryIssues;
  let filteredDaySecondaryHours = rawDaySecondaryHours;
  let filteredDaySecondaryFaced = rawDaySecondaryFaced;

  if (rawDaySecondaryIssues.length > 0) {
    let removedDaySecHours = 0;
    filteredDaySecondaryIssues = rawDaySecondaryIssues.filter((item) => {
      const itemName = item?.name || item?.issue || "";
      if (isIngotUnavailableIssue(itemName)) {
        removedDaySecHours +=
          Number(item.secondaryHoursLost ?? item.hours ?? item.hoursLost ?? 0) ||
          0;
        return false;
      }
      return true;
    });
    if (removedDaySecHours > 0) {
      filteredDaySecondaryHours = Math.max(
        0,
        Number((rawDaySecondaryHours - removedDaySecHours).toFixed(2)),
      );
    }
    if (filteredDaySecondaryIssues.length !== rawDaySecondaryIssues.length) {
      filteredDaySecondaryFaced = filteredDaySecondaryIssues
        .map((i) => i?.name || i?.issue || "")
        .filter(Boolean)
        .join(", ");
    }
  } else if (
    rawDaySecondaryFaced &&
    isIngotUnavailableIssue(rawDaySecondaryFaced)
  ) {
    const cleaned = stripIngotUnavailableNames(rawDaySecondaryFaced);
    filteredDaySecondaryFaced = cleaned;
    if (!cleaned) {
      filteredDaySecondaryHours = 0;
    }
  }

  return {
    productionHoursLost: Math.max(
      0,
      Number((rawDayTotalHours - excludedHours).toFixed(2)),
    ),
    secondaryProductionHoursLost: filteredDaySecondaryHours,
    secondaryHoursLost: filteredDaySecondaryHours,
    secondaryIssueFaced: filteredDaySecondaryFaced,
    secondaryIssues: filteredDaySecondaryIssues,
    issues: filteredIssues,
    excludedCuts,
  };
};

// Issues excluded from the Operator & Issues Overview table and overview metrics
export const EXCLUDED_OVERVIEW_ISSUES = [
  // "Scheduled Holds (Dross/Maintenance)",
  // "Scheduled Holds",
  // "Scheduled Hold",
  // "Mechanical (Cuppling/Share Pin)",
  // "Coiler Change",
  // "Ingot unavailable",
  // "Ingot Unavailable",
  // "Space issue",
  // "Other",
];

export const isExcludedOverviewIssue = (name) => {
  if (!name || typeof name !== "string") return false;
  const clean = name.trim().toLowerCase();
  return EXCLUDED_OVERVIEW_ISSUES.some(
    (item) => item.trim().toLowerCase() === clean,
  );
};

// Check if an issue represents Scheduled Holds / Dross / Maintenance
export const isScheduledHoldsIssue = (name) => {
  if (!name || typeof name !== "string") return false;
  const clean = name.trim().toLowerCase();
  return (
    clean.startsWith("scheduled hold") ||
    clean.includes("dross") ||
    clean.includes("maintenance") ||
    clean === "scheduled holds (dross/maintenance)"
  );
};

// Helper to extract secondary issue name and secondary hours lost from an issue
export const getSecondaryIssueInfo = (issue) => {
  if (!issue || typeof issue !== "object") {
    return {
      name: "",
      hoursLost: 0,
      items: [],
      netHoursLost: 0,
      operators: [],
      shifts: [],
    };
  }

  const defaultOperators = Array.isArray(issue.operators)
    ? issue.operators
    : issue.operator
      ? [issue.operator]
      : [];

  const defaultShifts = Array.isArray(issue.shifts)
    ? issue.shifts
    : issue.shift
      ? [issue.shift]
      : [];

  let items = [];
  if (
    Array.isArray(issue.secondaryIssues) &&
    issue.secondaryIssues.length > 0
  ) {
    items = issue.secondaryIssues.map((item) => {
      const itemOps = Array.isArray(item.operators)
        ? item.operators
        : item.operator
          ? [item.operator]
          : defaultOperators;
      const itemShifts = Array.isArray(item.shifts)
        ? item.shifts
        : item.shift
          ? [item.shift]
          : defaultShifts;
      return {
        name: item.name || item.issue || "",
        hours:
          Number(
            item.hours ?? item.secondaryHoursLost ?? item.hoursLost ?? 0,
          ) || 0,
        occurrences: item.occurrences ?? item.occurrence ?? 1,
        cuts: item.cuts ?? item.cut ?? 0,
        operators: itemOps,
        shifts: itemShifts,
        pcFollowUp:
          item.pcFollowUp || item.pc_follow_up || item["PC Follow Up"] || "",
      };
    });
  }

  const explicitName =
    issue.secondaryIssueFaced ||
    issue["Secondary Issue_Faced"] ||
    issue["Seconday Issue_Faced"] ||
    issue.secondaryIssue ||
    issue.secondary_issue_faced ||
    issue.secondary_issue ||
    "";

  const name =
    explicitName.trim() ||
    items
      .map((i) => i.name)
      .filter(Boolean)
      .join(", ");

  const rawHrs =
    issue.secondaryHoursLost ??
    issue.secondaryProductionHoursLost ??
    issue["Secondary production_hr_lost"] ??
    issue["secondary_production_hr_lost"] ??
    issue.secondaryHours ??
    (items.length > 0 ? items.reduce((sum, i) => sum + i.hours, 0) : 0);

  const hoursLost = Number(rawHrs) || 0;
  const netHoursLost =
    issue.netProductionHoursLost !== undefined
      ? Number(issue.netProductionHoursLost) || 0
      : Math.max(0, (issue.productionHoursLost || 0) - hoursLost);

  const allItemOps =
    items.length > 0
      ? [...new Set(items.flatMap((i) => i.operators || []))]
      : [];
  const allItemShifts =
    items.length > 0 ? [...new Set(items.flatMap((i) => i.shifts || []))] : [];

  return {
    name: String(name).trim(),
    hoursLost: Number(hoursLost.toFixed(2)),
    items,
    netHoursLost: Number(netHoursLost.toFixed(2)),
    operators: allItemOps.length > 0 ? allItemOps : defaultOperators,
    shifts: allItemShifts.length > 0 ? allItemShifts : defaultShifts,
  };
};

// Check if an issue represents "Others"
export const isOtherIssue = (name) => {
  if (!name || typeof name !== "string") return false;
  const clean = name.trim().toLowerCase();
  return clean === "others" || clean === "other" || clean.startsWith("other");
};

// Calculates the effective production hours lost to display for an issue in the daily overview table.
// For "Others", if sub-issues exist, sums their time lost to show the total for Others.
export const getIssueDisplayHoursLost = (issue, secInfo = null) => {
  if (!issue) return 0;
  const resolvedSecInfo = secInfo || getSecondaryIssueInfo(issue);
  const isOther = isOtherIssue(issue.name);

  const subIssuesTotal =
    resolvedSecInfo.items && resolvedSecInfo.items.length > 0
      ? resolvedSecInfo.items.reduce(
          (sum, item) => sum + (Number(item.hours) || 0),
          0,
        )
      : Number(resolvedSecInfo.hoursLost) || 0;

  if (isOther) {
    if (subIssuesTotal > 0) {
      const netHours = Number(resolvedSecInfo.netHoursLost) || 0;
      return Number((subIssuesTotal + netHours).toFixed(2));
    }
    return Number(issue.productionHoursLost) || 0;
  }

  return resolvedSecInfo.hoursLost > 0
    ? resolvedSecInfo.netHoursLost
    : Number(issue.productionHoursLost) || 0;
};

// Helper to extract secondary issue name and secondary hours lost from a day
export const getDaySecondaryInfo = (day) => {
  if (!day || typeof day !== "object") {
    return { name: "", hoursLost: 0, items: [] };
  }

  let items = [];
  if (Array.isArray(day.secondaryIssues) && day.secondaryIssues.length > 0) {
    items = day.secondaryIssues.map((item) => ({
      name: item.name || item.issue || "",
      hours:
        Number(item.secondaryHoursLost ?? item.hours ?? item.hoursLost ?? 0) ||
        0,
      occurrences: item.occurrences || 1,
      operators: item.operators || [],
      shifts: item.shifts || [],
      subtractedFrom: item.subtractedFrom || [],
    }));
  }

  const explicitName =
    day.secondaryIssueFaced ||
    day["Secondary Issue_Faced"] ||
    day["Seconday Issue_Faced"] ||
    day.secondary_issue_faced ||
    "";

  const name =
    explicitName.trim() ||
    items
      .map((i) => i.name)
      .filter(Boolean)
      .join(", ");

  const rawHrs =
    day.secondaryHoursLost ??
    day.secondaryProductionHoursLost ??
    day["Secondary production_hr_lost"] ??
    day["secondary_production_hr_lost"] ??
    (items.length > 0 ? items.reduce((sum, i) => sum + i.hours, 0) : 0);

  const hoursLost = Number(rawHrs) || 0;

  return {
    name: String(name).trim(),
    hoursLost: Number(hoursLost.toFixed(2)),
    items,
  };
};

// Helper to get the Monday of the current week in YYYY-MM-DD format
export const getMondayOfCurrentWeek = () => {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - (day === 0 ? 6 : day - 1);
  const monday = new Date(d.setDate(diff));
  const yyyy = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, "0");
  const dd = String(monday.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

// Returns current calendar month in YYYY-MM format
export const getCurrentMonthKey = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
};

// Formats YYYY-MM into a friendly month label (e.g. "September 2026")
export const formatMonthLabel = (monthKey) => {
  if (!monthKey) return "";
  const parts = monthKey.split("-").map(Number);
  if (parts.length !== 2 || parts.some(isNaN)) return monthKey;
  const [year, month] = parts;
  const d = new Date(year, month - 1, 1);
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
};

// Gets sorted list of all available YYYY-MM months covered by weeklyData
export const getAvailableMonths = (weeklyData) => {
  if (!Array.isArray(weeklyData)) return [];
  const monthSet = new Set();
  const currentCalMonth = getCurrentMonthKey();

  weeklyData.forEach((w) => {
    if (!w.week) return;
    monthSet.add(w.week.substring(0, 7));
    const parts = w.week.split("-").map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const baseDate = new Date(parts[0], parts[1] - 1, parts[2]);
      for (let i = 0; i < 7; i++) {
        const d = new Date(baseDate);
        d.setDate(baseDate.getDate() + i);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        monthSet.add(`${yyyy}-${mm}`);
      }
    }
  });

  return Array.from(monthSet)
    .sort()
    .filter(
      (m) =>
        m <= currentCalMonth ||
        weeklyData.some((w) => w.week && w.week.startsWith(m)),
    );
};

// Finds the month (YYYY-MM) that has the majority of days in a week starting on startMondayStr
export const getWeekMajorityMonth = (startMondayStr) => {
  if (!startMondayStr) return "";
  const parts = startMondayStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN))
    return startMondayStr.substring(0, 7);
  const [year, month, day] = parts;
  const baseDate = new Date(year, month - 1, day);
  const monthCounts = {};
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const monthStr = `${yyyy}-${mm}`;
    monthCounts[monthStr] = (monthCounts[monthStr] || 0) + 1;
  }
  return Object.keys(monthCounts).reduce((a, b) =>
    monthCounts[a] > monthCounts[b] ? a : b,
  );
};

// Checks if a week has any of its days in the target YYYY-MM month
export const doesWeekOverlapMonth = (weekStr, targetMonthStr) => {
  if (!weekStr || !targetMonthStr) return false;
  const { start, days } = getWeekRange(weekStr);
  const parts = start.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return false;
  const [year, month, day] = parts;
  const baseDate = new Date(year, month - 1, day);
  for (let i = 0; i < days; i++) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dayMonthStr = `${yyyy}-${mm}`;
    if (dayMonthStr === targetMonthStr) {
      return true;
    }
  }
  return false;
};

// Returns { start, end, days } for a week key:
// - Before 2026-12-21: Mon to Sun (7 days)
// - 2026-12-21: Mon to Sat only (6 days: Dec 21 - Dec 26)
// - After 2026-12-21: Sun to Sat (7 days)
export const getWeekRange = (weekStr) => {
  if (!weekStr) return { start: "", end: "", days: 7 };
  if (weekStr === "2026-12-21") {
    return { start: "2026-12-21", end: "2026-12-26", days: 6 };
  }
  const parts = weekStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return { start: weekStr, end: addDaysToStr(weekStr, 6), days: 7 };
  }
  if (weekStr > "2026-12-21") {
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (d.getDay() === 0) {
      return { start: weekStr, end: addDaysToStr(weekStr, 6), days: 7 };
    }
    const start = addDaysToStr(weekStr, -d.getDay());
    return { start, end: addDaysToStr(start, 6), days: 7 };
  }
  return { start: weekStr, end: addDaysToStr(weekStr, 6), days: 7 };
};

// Formats a week key for display in the dropdown
export const formatWeekLabel = (weekStr) => {
  if (!weekStr) return "";
  if (weekStr >= "2026-12-21") {
    const { start, end } = getWeekRange(weekStr);
    return formatDateRangeLabel(start, end);
  }
  return `Week of ${formatWeekDate(weekStr)}`;
};

// Helper to add days to a YYYY-MM-DD date string and return YYYY-MM-DD
export const addDaysToStr = (dateStr, days) => {
  if (!dateStr) return "";
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day);
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

// Calculate difference in days between two YYYY-MM-DD strings (inclusive)
export const getDaysDifference = (startStr, endStr) => {
  if (!startStr || !endStr) return 0;
  const p1 = startStr.split("-").map(Number);
  const p2 = endStr.split("-").map(Number);
  if (p1.length !== 3 || p2.length !== 3) return 0;
  const d1 = new Date(p1[0], p1[1] - 1, p1[2]);
  const d2 = new Date(p2[0], p2[1] - 1, p2[2]);
  const diffTime = d2.getTime() - d1.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays >= 0 ? diffDays + 1 : 0;
};

// Flattens weeklyData array into a continuous daily array with exact YYYY-MM-DD ISO dates
export const normalizeAllDailyData = (weeklyData) => {
  if (!Array.isArray(weeklyData)) return [];

  const allDays = [];
  const weekdaysByGetDay = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  weeklyData.forEach((w) => {
    if (!w.week) return;
    const { start: weekStartStr, days: weekDaysCount } = getWeekRange(w.week);
    const parts = weekStartStr.split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return;
    const [year, month, day] = parts;
    const baseDate = new Date(year, month - 1, day, 12, 0, 0);

    const sourceBreakdown = w.dailyIssueBreakdown || [];
    const sourceOperatorShifts = w.dailyOperatorShifts || [];
    const sourceDailyBundles = w.dailyBundles || [];

    for (let i = 0; i < weekDaysCount; i++) {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() + i);

      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const dateStr = `${yyyy}-${mm}-${dd}`;

      const dayNum = d.getDate();
      const monthStr = months[d.getMonth()];
      const dateLabel = `${String(dayNum).padStart(2, "0")} ${monthStr}`;
      const dateLabelAlt = `${monthStr} ${String(dayNum).padStart(2, "0")}`;

      const record = sourceBreakdown.find((r) => {
        if (!r.date) return false;
        const normalized = r.date.trim().toLowerCase();
        return (
          normalized ===
            `${String(dayNum).padStart(2, "0")} ${monthStr}`.toLowerCase() ||
          normalized === `${dayNum} ${monthStr}`.toLowerCase() ||
          normalized ===
            `${monthStr} ${String(dayNum).padStart(2, "0")}`.toLowerCase() ||
          normalized === `${monthStr} ${dayNum}`.toLowerCase()
        );
      });

      const dayShiftRecord = sourceOperatorShifts.find((r) => {
        if (!r.date) return false;
        const normalized = r.date.trim().toLowerCase();
        return (
          normalized ===
            `${String(dayNum).padStart(2, "0")} ${monthStr}`.toLowerCase() ||
          normalized === `${dayNum} ${monthStr}`.toLowerCase() ||
          normalized ===
            `${monthStr} ${String(dayNum).padStart(2, "0")}`.toLowerCase() ||
          normalized === `${monthStr} ${dayNum}`.toLowerCase()
        );
      });

      const dayBundleRecord = sourceDailyBundles.find((r) => {
        if (!r.date) return false;
        const normalized = r.date.trim().toLowerCase();
        return (
          normalized ===
            `${String(dayNum).padStart(2, "0")} ${monthStr}`.toLowerCase() ||
          normalized === `${dayNum} ${monthStr}`.toLowerCase() ||
          normalized ===
            `${monthStr} ${String(dayNum).padStart(2, "0")}`.toLowerCase() ||
          normalized === `${monthStr} ${dayNum}`.toLowerCase()
        );
      });

      const bundlePlanned =
        typeof record?.bundlePlanned === "number"
          ? record.bundlePlanned
          : typeof dayBundleRecord?.bundlePlanned === "number"
            ? dayBundleRecord.bundlePlanned
            : null;

      const bundleActual =
        typeof record?.bundleActual === "number"
          ? record.bundleActual
          : typeof dayBundleRecord?.bundleActual === "number"
            ? dayBundleRecord.bundleActual
            : null;

      const avgPurity =
        typeof record?.avgPurity === "number"
          ? record.avgPurity
          : typeof dayBundleRecord?.avgPurity === "number"
            ? dayBundleRecord.avgPurity
            : null;

      const cleanedDay = filterIngotUnavailableFromDay(record);

      allDays.push({
        dateStr,
        dateObj: d,
        weekday: weekdaysByGetDay[d.getDay()],
        dateLabel,
        dateLabelAlt,
        bundlePlanned,
        bundleActual,
        avgPurity,
        productionHoursLost: cleanedDay.productionHoursLost,
        secondaryProductionHoursLost: cleanedDay.secondaryProductionHoursLost,
        secondaryHoursLost: cleanedDay.secondaryHoursLost,
        secondaryIssueFaced: cleanedDay.secondaryIssueFaced,
        secondaryIssues: cleanedDay.secondaryIssues,
        issues: cleanedDay.issues,
        operatorShifts: Array.isArray(dayShiftRecord?.operators)
          ? dayShiftRecord.operators
          : [],
      });
    }
  });

  allDays.sort((a, b) => a.dateStr.localeCompare(b.dateStr));

  // Deduplicate by dateStr
  const uniqueMap = new Map();
  allDays.forEach((day) => uniqueMap.set(day.dateStr, day));
  return Array.from(uniqueMap.values());
};
