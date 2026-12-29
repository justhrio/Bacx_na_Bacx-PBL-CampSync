import { useMemo, useState } from "react";
import type { EventRecord } from "../../lib/portalData";

export type CalendarCategory = "exam" | "holiday" | "academic" | "proposal";

export interface ApcCalendarEntry {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
  category: CalendarCategory;
  term: "Term 1" | "Term 2" | "Term 3" | "CampusSync";
  note: string;
}

/**
 * Sample Asia Pacific College (APC) AY 2026–2027 Trimester Academic Calendar
 * (Reference example for Activity Facilitators planning event proposals).
 */
export const APC_SAMPLE_CALENDAR: ApcCalendarEntry[] = [
  // Term 1 (AY 2026–2027: Aug – Dec 2026)
  {
    id: "apc-t1-enroll",
    title: "Term 1 Enrollment & Advising",
    startDate: "2026-08-17",
    endDate: "2026-08-21",
    category: "academic",
    term: "Term 1",
    note: "AY 2026–2027 First Trimester registration and course adjustment window.",
  },
  {
    id: "apc-hol-ninoy",
    title: "Ninoy Aquino Day",
    startDate: "2026-08-21",
    endDate: "2026-08-21",
    category: "holiday",
    term: "Term 1",
    note: "Special non-working holiday — campus offices closed.",
  },
  {
    id: "apc-t1-start",
    title: "Start of Term 1 Classes",
    startDate: "2026-08-24",
    endDate: "2026-08-24",
    category: "academic",
    term: "Term 1",
    note: "First day of Term 1 classes for AY 2026–2027.",
  },
  {
    id: "apc-hol-heroes",
    title: "National Heroes Day",
    startDate: "2026-08-31",
    endDate: "2026-08-31",
    category: "holiday",
    term: "Term 1",
    note: "Regular national holiday — no classes or campus events.",
  },
  {
    id: "apc-t1-orgfair",
    title: "Student Org Fair & Recruitment Week",
    startDate: "2026-09-07",
    endDate: "2026-09-11",
    category: "academic",
    term: "Term 1",
    note: "Recognized APC student organizations host booths and general assemblies.",
  },
  {
    id: "apc-t1-midterms",
    title: "Term 1 Midterm Examinations",
    startDate: "2026-10-12",
    endDate: "2026-10-17",
    category: "exam",
    term: "Term 1",
    note: "Academic examination period — avoid scheduling major student org activities.",
  },
  {
    id: "apc-hol-undas",
    title: "All Saints' & All Souls' Day",
    startDate: "2026-11-01",
    endDate: "2026-11-02",
    category: "holiday",
    term: "Term 1",
    note: "Special non-working holidays — campus closed.",
  },
  {
    id: "apc-hol-bonifacio",
    title: "Bonifacio Day",
    startDate: "2026-11-30",
    endDate: "2026-11-30",
    category: "holiday",
    term: "Term 1",
    note: "Regular national holiday — no classes.",
  },
  {
    id: "apc-t1-finals",
    title: "Term 1 Final Examinations",
    startDate: "2026-12-01",
    endDate: "2026-12-05",
    category: "exam",
    term: "Term 1",
    note: "Term 1 Finals Week — academic blackout period for student events.",
  },
  {
    id: "apc-hol-immaculate",
    title: "Feast of the Immaculate Conception",
    startDate: "2026-12-08",
    endDate: "2026-12-08",
    category: "holiday",
    term: "Term 1",
    note: "Special non-working holiday — no classes.",
  },
  {
    id: "apc-t1-grades",
    title: "Term 1 Grade Consultation & Clearance",
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    category: "academic",
    term: "Term 1",
    note: "Final grade consultation and end-of-term student clearance window.",
  },
  {
    id: "apc-hol-christmas-break",
    title: "Christmas & Year-End Academic Break",
    startDate: "2026-12-21",
    endDate: "2026-12-31",
    category: "holiday",
    term: "Term 1",
    note: "Institutional holiday break — campus events suspended.",
  },
  {
    id: "apc-hol-christmas",
    title: "Christmas Day",
    startDate: "2026-12-25",
    endDate: "2026-12-25",
    category: "holiday",
    term: "Term 1",
    note: "Regular national holiday.",
  },
  {
    id: "apc-hol-rizal",
    title: "Rizal Day",
    startDate: "2026-12-30",
    endDate: "2026-12-30",
    category: "holiday",
    term: "Term 1",
    note: "Regular national holiday.",
  },

  // Term 2 (AY 2026–2027: Jan – Apr 2027)
  {
    id: "apc-hol-newyear",
    title: "New Year's Day",
    startDate: "2027-01-01",
    endDate: "2027-01-01",
    category: "holiday",
    term: "Term 2",
    note: "Regular national holiday — campus closed.",
  },
  {
    id: "apc-t2-enroll",
    title: "Term 2 Enrollment & Advising",
    startDate: "2027-01-04",
    endDate: "2027-01-08",
    category: "academic",
    term: "Term 2",
    note: "Second Trimester registration and schedule advising.",
  },
  {
    id: "apc-t2-start",
    title: "Start of Term 2 Classes",
    startDate: "2027-01-11",
    endDate: "2027-01-11",
    category: "academic",
    term: "Term 2",
    note: "First day of Term 2 classes for AY 2026–2027.",
  },
  {
    id: "apc-hol-cny",
    title: "Chinese New Year",
    startDate: "2027-02-06",
    endDate: "2027-02-06",
    category: "holiday",
    term: "Term 2",
    note: "Special non-working holiday.",
  },
  {
    id: "apc-t2-midterms",
    title: "Term 2 Midterm Examinations",
    startDate: "2027-02-22",
    endDate: "2027-02-27",
    category: "exam",
    term: "Term 2",
    note: "Midterm examination period — avoid scheduling non-academic activities.",
  },
  {
    id: "apc-hol-edsa",
    title: "EDSA People Power Anniversary",
    startDate: "2027-02-25",
    endDate: "2027-02-25",
    category: "holiday",
    term: "Term 2",
    note: "Institutional / national observance.",
  },
  {
    id: "apc-t2-foundation",
    title: "APC Foundation Week",
    startDate: "2027-03-15",
    endDate: "2027-03-19",
    category: "academic",
    term: "Term 2",
    note: "Annual Asia Pacific College Foundation Week celebrations and org showcases.",
  },
  {
    id: "apc-hol-holyweek",
    title: "Holy Week Academic Break",
    startDate: "2027-03-25",
    endDate: "2027-03-27",
    category: "holiday",
    term: "Term 2",
    note: "Maundy Thursday through Black Saturday — campus closed.",
  },
  {
    id: "apc-t2-finals",
    title: "Term 2 Final Examinations",
    startDate: "2027-04-05",
    endDate: "2027-04-10",
    category: "exam",
    term: "Term 2",
    note: "Term 2 Finals Week — academic blackout period for student events.",
  },
  {
    id: "apc-hol-kagitingan",
    title: "Araw ng Kagitingan",
    startDate: "2027-04-09",
    endDate: "2027-04-09",
    category: "holiday",
    term: "Term 2",
    note: "Regular national holiday.",
  },
  {
    id: "apc-t2-break",
    title: "Term 2 Intersession Break",
    startDate: "2027-04-12",
    endDate: "2027-04-23",
    category: "academic",
    term: "Term 2",
    note: "Inter-term break prior to Term 3 enrollment.",
  },

  // Term 3 (AY 2026–2027: May – Aug 2027)
  {
    id: "apc-t3-enroll",
    title: "Term 3 Enrollment & Registration",
    startDate: "2027-04-26",
    endDate: "2027-04-30",
    category: "academic",
    term: "Term 3",
    note: "Third Trimester registration and internship advising.",
  },
  {
    id: "apc-hol-labor",
    title: "Labor Day",
    startDate: "2027-05-01",
    endDate: "2027-05-01",
    category: "holiday",
    term: "Term 3",
    note: "Regular national holiday — campus closed.",
  },
  {
    id: "apc-t3-start",
    title: "Start of Term 3 Classes",
    startDate: "2027-05-03",
    endDate: "2027-05-03",
    category: "academic",
    term: "Term 3",
    note: "First day of Term 3 classes for AY 2026–2027.",
  },
  {
    id: "apc-hol-independence",
    title: "Philippine Independence Day",
    startDate: "2027-06-12",
    endDate: "2027-06-12",
    category: "holiday",
    term: "Term 3",
    note: "Regular national holiday.",
  },
  {
    id: "apc-t3-midterms",
    title: "Term 3 Midterm Examinations",
    startDate: "2027-06-14",
    endDate: "2027-06-19",
    category: "exam",
    term: "Term 3",
    note: "Midterm examination period — avoid scheduling major org events.",
  },
  {
    id: "apc-t3-finals",
    title: "Term 3 Final Examinations",
    startDate: "2027-07-26",
    endDate: "2027-07-31",
    category: "exam",
    term: "Term 3",
    note: "Term 3 Finals Week — academic blackout period.",
  },
  {
    id: "apc-t3-break",
    title: "Term 3 Academic Break",
    startDate: "2027-08-02",
    endDate: "2027-08-13",
    category: "academic",
    term: "Term 3",
    note: "End-of-year break prior to AY 2027–2028 Term 1.",
  },
];

const CATEGORY_META: Record<
  CalendarCategory,
  { label: string; dotClass: string; badgeClass: string; pillClass: string }
> = {
  exam: {
    label: "Exam Week",
    dotClass: "bg-danger",
    badgeClass: "bg-danger bg-opacity-10 text-danger border border-danger-subtle",
    pillClass: "bg-danger bg-opacity-10 text-danger border border-danger-subtle",
  },
  holiday: {
    label: "Holiday / Break",
    dotClass: "bg-warning",
    badgeClass: "bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle",
    pillClass: "bg-warning bg-opacity-25 text-warning-emphasis border border-warning-subtle",
  },
  academic: {
    label: "APC Academic",
    dotClass: "bg-success",
    badgeClass: "bg-success bg-opacity-10 text-success border border-success-subtle",
    pillClass: "bg-success bg-opacity-10 text-success border border-success-subtle",
  },
  proposal: {
    label: "Org Proposal",
    dotClass: "bg-primary",
    badgeClass: "bg-primary bg-opacity-10 text-primary border border-primary-subtle",
    pillClass: "bg-primary bg-opacity-10 text-primary border border-primary-subtle",
  },
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatDateRangeShort(startIso: string, endIso: string): string {
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(s.getTime())) return startIso;
  const sStr = s.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (startIso === endIso || Number.isNaN(e.getTime())) return sStr;
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const eStr = sameMonth
    ? String(e.getDate())
    : e.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${sStr}–${eStr}`;
}

function normalizeIso(val?: string | null): string | null {
  if (!val) return null;
  const m = String(val).match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().split("T")[0];
}

export function ApcSchoolCalendarCard({ events }: { events: EventRecord[] }) {
  const today = useMemo(() => new Date(), []);
  const todayIso = useMemo(
    () => toIsoDate(today.getFullYear(), today.getMonth(), today.getDate()),
    [today]
  );

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedIso, setSelectedIso] = useState<string>(todayIso);
  const [activeCategory, setActiveCategory] = useState<"all" | CalendarCategory>("all");

  // Merge APC sample calendar entries + Facilitator's own CampusSync events
  const allEntries = useMemo<ApcCalendarEntry[]>(() => {
    const proposalEntries: ApcCalendarEntry[] = [];
    for (const ev of events) {
      const iso = normalizeIso(ev.event_date);
      if (!iso) continue;
      proposalEntries.push({
        id: `proposal-${ev.event_id}`,
        title: ev.title,
        startDate: iso,
        endDate: iso,
        category: "proposal",
        term: "CampusSync",
        note: `${ev.organization || "Student Org"} · ${ev.venue || "Campus Venue"} (${(
          ev.status || "pending"
        ).replace("_", " ")})`,
      });
    }
    return [...APC_SAMPLE_CALENDAR, ...proposalEntries];
  }, [events]);

  const filteredEntries = useMemo(
    () =>
      activeCategory === "all"
        ? allEntries
        : allEntries.filter((e) => e.category === activeCategory),
    [allEntries, activeCategory]
  );

  const monthLabel = useMemo(
    () =>
      new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      }),
    [viewYear, viewMonth]
  );

  // Build 6-week (or 5-week) calendar grid cells
  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
    const totalCells = startWeekday + daysInMonth > 35 ? 42 : 35;

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i++) {
      if (i < startWeekday) {
        const d = prevMonthDays - startWeekday + i + 1;
        const dt = new Date(viewYear, viewMonth - 1, d);
        cells.push({
          iso: toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate()),
          day: d,
          inMonth: false,
        });
      } else if (i < startWeekday + daysInMonth) {
        const d = i - startWeekday + 1;
        cells.push({
          iso: toIsoDate(viewYear, viewMonth, d),
          day: d,
          inMonth: true,
        });
      } else {
        const d = i - (startWeekday + daysInMonth) + 1;
        const dt = new Date(viewYear, viewMonth + 1, d);
        cells.push({
          iso: toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate()),
          day: d,
          inMonth: false,
        });
      }
    }
    return cells;
  }, [viewYear, viewMonth]);

  // Index entries by ISO date for fast O(1) cell lookup
  const entriesByDate = useMemo(() => {
    const map = new Map<string, ApcCalendarEntry[]>();
    for (const cell of calendarDays) {
      const hits = filteredEntries.filter(
        (e) => cell.iso >= e.startDate && cell.iso <= e.endDate
      );
      if (hits.length > 0) map.set(cell.iso, hits);
    }
    return map;
  }, [calendarDays, filteredEntries]);

  // Entries overlapping the currently viewed month
  const monthEntries = useMemo(() => {
    const monthStart = toIsoDate(viewYear, viewMonth, 1);
    const monthEnd = toIsoDate(viewYear, viewMonth, new Date(viewYear, viewMonth + 1, 0).getDate());
    return filteredEntries
      .filter((e) => e.endDate >= monthStart && e.startDate <= monthEnd)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [filteredEntries, viewYear, viewMonth]);

  const selectedDayEntries = useMemo(
    () =>
      filteredEntries.filter((e) => selectedIso >= e.startDate && selectedIso <= e.endDate),
    [filteredEntries, selectedIso]
  );

  const handleShiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const handleJumpTo = (year: number, monthIndex: number) => {
    setViewYear(year);
    setViewMonth(monthIndex);
    setSelectedIso(toIsoDate(year, monthIndex, 1));
  };

  return (
    <div className="card">
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <h2 className="h5 card-title mb-0">
            <i className="bi bi-calendar3 me-2 text-primary" aria-hidden="true" />
            Asia Pacific College School Calendar
          </h2>
          <small className="text-muted">
            Sample AY 2026–2027 Trimester Schedule (Term 1–3) &middot; Reference for event planning
          </small>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          {/* Quick Term Jump Pills */}
          <div className="btn-group btn-group-sm" role="group" aria-label="Jump to APC Term">
            <button
              type="button"
              onClick={() => handleJumpTo(2026, 11)}
              className={`btn ${
                viewYear === 2026 && viewMonth >= 7 && viewMonth <= 11
                  ? "btn-primary"
                  : "btn-outline-secondary"
              }`}
            >
              Term 1
            </button>
            <button
              type="button"
              onClick={() => handleJumpTo(2027, 0)}
              className={`btn ${
                viewYear === 2027 && viewMonth >= 0 && viewMonth <= 3
                  ? "btn-primary"
                  : "btn-outline-secondary"
              }`}
            >
              Term 2
            </button>
            <button
              type="button"
              onClick={() => handleJumpTo(2027, 4)}
              className={`btn ${
                viewYear === 2027 && viewMonth >= 4 && viewMonth <= 7
                  ? "btn-primary"
                  : "btn-outline-secondary"
              }`}
            >
              Term 3
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setViewYear(today.getFullYear());
              setViewMonth(today.getMonth());
              setSelectedIso(todayIso);
            }}
            className="btn btn-sm btn-outline-secondary"
          >
            Today
          </button>
        </div>
      </div>

      <div className="card-body">
        <div className="row g-4">
          {/* Left: Interactive Monthly Grid */}
          <div className="col-lg-8">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <div className="d-flex align-items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShiftMonth(-1)}
                  className="btn btn-sm btn-outline-secondary"
                  aria-label="Previous month"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
                <h3 className="h6 mb-0 fw-semibold px-1" style={{ minWidth: 140, textAlign: "center" }}>
                  {monthLabel}
                </h3>
                <button
                  type="button"
                  onClick={() => handleShiftMonth(1)}
                  className="btn btn-sm btn-outline-secondary"
                  aria-label="Next month"
                >
                  <i className="bi bi-chevron-right" aria-hidden="true" />
                </button>
              </div>

              {/* Filter Legend */}
              <div className="d-flex flex-wrap align-items-center gap-1">
                {(
                  [
                    ["all", "All"],
                    ["exam", "Exams"],
                    ["holiday", "Holidays"],
                    ["academic", "Academic"],
                    ["proposal", "My Proposals"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveCategory(key)}
                    className={`btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1 ${
                      activeCategory === key ? "btn-secondary" : "btn-outline-secondary"
                    }`}
                    style={{ fontSize: "0.75rem", height: 26 }}
                  >
                    {key !== "all" && (
                      <span
                        className={`rounded-circle d-inline-block ${CATEGORY_META[key].dotClass}`}
                        style={{ width: 7, height: 7 }}
                      />
                    )}
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Weekday Header + 7-Column Grid */}
            <div className="border rounded overflow-hidden">
              <div
                className="bg-light border-bottom"
                style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}
              >
                {WEEKDAYS.map((dayName) => (
                  <div
                    key={dayName}
                    className="text-center py-2 small fw-semibold text-muted"
                    style={{ fontSize: "0.75rem" }}
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                  gap: 1,
                  backgroundColor: "var(--bs-border-color)",
                }}
              >
                {calendarDays.map((cell) => {
                  const items = entriesByDate.get(cell.iso) || [];
                  const isToday = cell.iso === todayIso;
                  const isSelected = cell.iso === selectedIso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setSelectedIso(cell.iso)}
                      className={`text-start border-0 p-1 p-md-2 d-flex flex-column align-items-stretch ${
                        cell.inMonth ? "bg-white" : "bg-light text-muted"
                      }`}
                      style={{
                        minHeight: 74,
                        outline: isSelected ? "2px solid var(--bs-primary)" : "none",
                        outlineOffset: -2,
                        cursor: "pointer",
                      }}
                    >
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <span
                          className={`small tabular-nums ${
                            isToday
                              ? "badge rounded-pill bg-primary text-white"
                              : cell.inMonth
                              ? "fw-medium text-body"
                              : "text-muted opacity-75"
                          }`}
                          style={{ fontSize: "0.75rem" }}
                        >
                          {cell.day}
                        </span>
                        {/* Compact dots on narrow mobile screens */}
                        {items.length > 0 && (
                          <span className="d-inline-flex d-md-none gap-1">
                            {items.slice(0, 3).map((it) => (
                              <span
                                key={it.id}
                                className={`rounded-circle ${CATEGORY_META[it.category].dotClass}`}
                                style={{ width: 6, height: 6 }}
                              />
                            ))}
                          </span>
                        )}
                      </div>

                      {/* Scannable mini pills on tablet/desktop */}
                      <div className="d-none d-md-flex flex-column gap-1 w-100 overflow-hidden">
                        {items.slice(0, 2).map((it) => (
                          <span
                            key={it.id}
                            className={`text-truncate rounded px-1 ${CATEGORY_META[it.category].pillClass}`}
                            style={{ fontSize: "0.68rem", lineHeight: 1.35 }}
                            title={it.title}
                          >
                            {it.title}
                          </span>
                        ))}
                        {items.length > 2 && (
                          <span className="text-muted" style={{ fontSize: "0.65rem" }}>
                            +{items.length - 2} more
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Date Detail Bar */}
            <div className="mt-3 p-3 rounded border bg-light">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <span className="small fw-semibold text-body">
                  <i className="bi bi-calendar-check me-1 text-primary" aria-hidden="true" />
                  Selected Date:{" "}
                  {new Date(`${selectedIso}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
                <span className="badge bg-white text-secondary border">
                  {selectedDayEntries.length} item{selectedDayEntries.length === 1 ? "" : "s"}
                </span>
              </div>
              {selectedDayEntries.length === 0 ? (
                <div className="small text-muted">
                  No APC exam blackout dates, holidays, or scheduled events on this date.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {selectedDayEntries.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white border rounded p-2 px-3 d-flex flex-wrap justify-content-between align-items-start gap-2"
                    >
                      <div className="min-w-0">
                        <div className="small fw-semibold text-body">{item.title}</div>
                        <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                          {item.note}
                        </div>
                      </div>
                      <span className={`badge ${CATEGORY_META[item.category].badgeClass}`}>
                        {CATEGORY_META[item.category].label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Month Schedule & Key APC Dates */}
          <div className="col-lg-4 d-flex flex-column">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <h3 className="h6 mb-0 fw-semibold">{monthLabel} Schedule</h3>
              <span className="badge bg-light text-secondary border">
                {monthEntries.length} {monthEntries.length === 1 ? "entry" : "entries"}
              </span>
            </div>

            <div
              className="border rounded p-2 bg-light flex-grow-1 d-flex flex-column gap-2"
              style={{ maxHeight: 480, overflowY: "auto" }}
            >
              {monthEntries.length === 0 ? (
                <div className="p-4 text-center text-muted small">
                  No scheduled APC calendar entries for {monthLabel}.
                </div>
              ) : (
                monthEntries.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedIso(item.startDate)}
                    className={`text-start bg-white border rounded p-2 px-3 w-100 ${
                      selectedIso >= item.startDate && selectedIso <= item.endDate
                        ? "border-primary"
                        : ""
                    }`}
                    style={{ cursor: "pointer" }}
                  >
                    <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                      <span className="small fw-semibold text-primary tabular-nums">
                        {formatDateRangeShort(item.startDate, item.endDate)}
                      </span>
                      <span
                        className={`badge ${CATEGORY_META[item.category].badgeClass}`}
                        style={{ fontSize: "0.68rem" }}
                      >
                        {CATEGORY_META[item.category].label}
                      </span>
                    </div>
                    <div className="small fw-semibold text-body">{item.title}</div>
                    <div className="text-muted mt-1" style={{ fontSize: "0.74rem" }}>
                      {item.note}
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="form-text mt-2 mb-0">
              Sample calendar based on Asia Pacific College&apos;s trimestral schedule (Term 1–3).
              Always confirm final exam dates and holidays with the APC Office of the Registrar.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ApcSchoolCalendarCard;
