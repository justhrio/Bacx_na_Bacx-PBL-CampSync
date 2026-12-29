import { useState } from "react";

type CalendarViewKey = "full-ay" | "term-2";

const APC_CALENDAR_VIEWS: Record<
  CalendarViewKey,
  {
    label: string;
    title: string;
    subtitle: string;
    src: string;
    officialUrl: string;
  }
> = {
  "full-ay": {
    label: "AY 2026–2027 Full Year",
    title: "Asia Pacific College Collegiate Calendar (AY 2026–2027)",
    subtitle: "Official Office of the Registrar calendar covering 1st, 2nd, and 3rd Trimesters",
    src: "/assets/images/apc-collegiate-calendar-2026-27.png",
    officialUrl:
      "https://www.apc.edu.ph/wp-content/uploads/2026/08/APC-Collegiate-Calendar-2026-27-v1.png",
  },
  "term-2": {
    label: "2nd Trimester",
    title: "Asia Pacific College College Calendar (AY 2026–2027, 2nd Trimester)",
    subtitle: "Detailed 2nd Trimester schedule, holidays, exam weeks, and activity dates",
    src: "/assets/images/apc-term2-calendar-2026-27.png",
    officialUrl:
      "https://www.apc.edu.ph/wp-content/uploads/2026/10/Term-2-Calendar-AY2026-27-College-v1-1.png",
  },
};

export function ApcSchoolCalendarCard() {
  const [activeView, setActiveView] = useState<CalendarViewKey>("full-ay");
  const [zoomOpen, setZoomOpen] = useState(false);

  const current = APC_CALENDAR_VIEWS[activeView];

  return (
    <>
      <div className="card">
        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <h2 className="h5 card-title mb-0">
              <i className="bi bi-calendar3 me-2 text-primary" aria-hidden="true" />
              Asia Pacific College School Calendar
            </h2>
            <small className="text-muted">{current.subtitle}</small>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <div className="btn-group btn-group-sm" role="group" aria-label="APC Calendar view">
              {(["full-ay", "term-2"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveView(key)}
                  className={`btn ${
                    activeView === key ? "btn-primary" : "btn-outline-secondary"
                  }`}
                >
                  {APC_CALENDAR_VIEWS[key].label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              className="btn btn-sm btn-outline-secondary"
            >
              <i className="bi bi-zoom-in me-1" aria-hidden="true" />
              Expand
            </button>

            <a
              href={current.src}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-outline-secondary"
            >
              <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
              Open Image
            </a>
          </div>
        </div>

        <div className="card-body">
          <div className="border rounded bg-white p-2 p-md-3 text-center">
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              className="border-0 bg-transparent p-0 d-inline-block w-100"
              style={{ cursor: "zoom-in" }}
              aria-label={`Expand ${current.title}`}
            >
              <img
                src={current.src}
                alt={current.title}
                className="img-fluid rounded mx-auto d-block"
                style={{ maxHeight: 780, width: "auto" }}
                loading="lazy"
              />
            </button>
          </div>

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
            <small className="text-muted">
              Source: Asia Pacific College &mdash; Office of the Registrar (
              <a
                href={current.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-decoration-none"
              >
                apc.edu.ph
              </a>
              ). Click the calendar image to enlarge.
            </small>
            <small className="text-muted">Check exam weeks &amp; holidays before submitting proposals</small>
          </div>
        </div>
      </div>

      {zoomOpen && (
        <div
          className="metis-react-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={current.title}
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content">
              <div className="modal-header">
                <h3 className="h6 modal-title mb-0 fw-semibold">{current.title}</h3>
                <div className="d-flex align-items-center gap-2">
                  <a
                    href={current.src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-outline-secondary"
                  >
                    <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
                    Open in New Tab
                  </a>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={() => setZoomOpen(false)}
                    aria-label="Close calendar preview"
                  />
                </div>
              </div>
              <div className="modal-body bg-white text-center p-2 p-md-3">
                <img
                  src={current.src}
                  alt={current.title}
                  className="img-fluid mx-auto d-block"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default ApcSchoolCalendarCard;
