import { useEffect, useState } from "react";
import {
  formatEventDateDisplay,
  loadPublicSurveyWithFallback,
  submitPublicSurveyWithFallback,
  type LoadedPublicSurvey,
} from "../../lib/portalData";

const RATING_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very Good",
  5: "Excellent",
};

export function PublicSurveyPage({ surveyToken }: { surveyToken: string }) {
  const [survey, setSurvey] = useState<LoadedPublicSurvey | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [respondentRole, setRespondentRole] = useState<"student" | "faculty" | "staff">("student");
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadSurvey = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const loaded = await loadPublicSurveyWithFallback(surveyToken);
        if (!cancelled) {
          if (loaded) {
            setSurvey(loaded);
          } else {
            setLoadError(
              "This post-event evaluation survey link is invalid, expired, or has been closed by the institution."
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Unable to load the post-event evaluation survey."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadSurvey();
    return () => {
      cancelled = true;
    };
  }, [surveyToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!survey || submitting) return;
    setSubmitError("");

    for (let i = 0; i < survey.questions.length; i++) {
      const q = survey.questions[i];
      const val = answers[q.id];
      if (q.required && (val === undefined || val === null || String(val).trim() === "")) {
        setSubmitError(`Please answer Question ${i + 1} before submitting.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      await submitPublicSurveyWithFallback({
        survey,
        respondentRole,
        answers,
      });
      setSubmitted(true);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Could not submit your response. Please try again in a moment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex flex-column bg-body-tertiary">
      {/* Metis Top Public Header */}
      <header className="bg-white border-bottom sticky-top">
        <div
          className="container py-3 d-flex align-items-center justify-content-between gap-2"
          style={{ maxWidth: 780 }}
        >
          <div className="d-flex align-items-center gap-2 min-w-0">
            <img
              src="/assets/images/campussync-logo.svg"
              alt=""
              width={28}
              height={28}
              className="flex-shrink-0"
            />
            <div className="min-w-0">
              <div className="fw-bold text-primary-emphasis lh-sm text-truncate">CampusSync</div>
              <div className="text-muted small lh-sm text-truncate">Post-Event Evaluation Form</div>
            </div>
          </div>
          <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle px-2 py-1 flex-shrink-0">
            <i className="bi bi-shield-check me-1" aria-hidden="true" />
            No Login Required
          </span>
        </div>
      </header>

      {/* Main Centered Metis Form Container */}
      <main className="flex-grow-1 py-4 py-md-5">
        <div className="container" style={{ maxWidth: 780 }}>
          {loading ? (
            <div className="card">
              <div className="card-body py-5 text-center">
                <div className="spinner-border text-primary mb-3" role="status">
                  <span className="visually-hidden">Loading...</span>
                </div>
                <h1 className="h5 mb-1">Loading Post-Event Evaluation...</h1>
                <p className="text-muted small mb-0">
                  Fetching the official institutional survey questionnaire.
                </p>
              </div>
            </div>
          ) : loadError || !survey ? (
            <div className="card border-danger-subtle">
              <div className="card-body py-5 text-center">
                <div
                  className="stats-icon bg-danger bg-opacity-10 text-danger mx-auto mb-3"
                  style={{ width: 52, height: 52 }}
                >
                  <i className="bi bi-exclamation-circle fs-4" aria-hidden="true" />
                </div>
                <h1 className="h5 mb-2">Survey Unavailable</h1>
                <p className="text-muted small mx-auto mb-0" style={{ maxWidth: 440 }}>
                  {loadError || "This evaluation survey could not be located."}
                </p>
              </div>
            </div>
          ) : submitted ? (
            <div className="card border-success-subtle">
              <div className="card-body py-5 text-center">
                <div
                  className="stats-icon bg-success bg-opacity-10 text-success mx-auto mb-3"
                  style={{ width: 56, height: 56 }}
                >
                  <i className="bi bi-check-circle-fill fs-3" aria-hidden="true" />
                </div>
                <h1 className="h4 mb-2">Thank You for Your Feedback</h1>
                <p className="text-muted small mx-auto mb-3" style={{ maxWidth: 460 }}>
                  Your anonymous evaluation for <strong className="text-body">{survey.eventTitle}</strong>{" "}
                  has been recorded for institutional event reporting.
                </p>
                <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle px-3 py-2">
                  <i className="bi bi-shield-check me-1" aria-hidden="true" />
                  Response Logged Successfully
                </span>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="d-flex flex-column gap-3">
              {/* Event & Survey Overview Card */}
              <div className="card overflow-hidden">
                <div className="bg-primary" style={{ height: 4 }} />
                <div className="card-body p-4">
                  <span className="badge bg-light text-secondary border mb-2">
                    <i className="bi bi-clipboard-check me-1" aria-hidden="true" />
                    Official Post-Event Evaluation
                  </span>
                  <h1 className="h4 fw-semibold mb-1">{survey.surveyTitle}</h1>
                  <p className="text-primary fw-medium mb-2">{survey.eventTitle}</p>
                  {survey.description && (
                    <p className="text-muted small mb-3">{survey.description}</p>
                  )}

                  <div className="d-flex flex-wrap align-items-center gap-3 pt-3 border-top small text-muted">
                    <span className="fw-medium text-body">
                      <i className="bi bi-people me-1 text-primary" aria-hidden="true" />
                      {survey.organization}
                    </span>
                    {survey.eventDate && (
                      <span>
                        <i className="bi bi-calendar-event me-1 text-primary" aria-hidden="true" />
                        {formatEventDateDisplay(survey.eventDate)}
                      </span>
                    )}
                    {survey.venue && (
                      <span>
                        <i className="bi bi-geo-alt me-1 text-primary" aria-hidden="true" />
                        {survey.venue}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Anonymous Respondent Role Selector */}
              <div className="card">
                <div className="card-body p-4">
                  <label className="form-label fw-semibold mb-2">
                    Your Institutional Role (Anonymous)
                  </label>
                  <div className="row g-2">
                    {(["student", "faculty", "staff"] as const).map((role) => {
                      const active = respondentRole === role;
                      return (
                        <div className="col-4" key={role}>
                          <button
                            type="button"
                            onClick={() => setRespondentRole(role)}
                            className={`btn w-100 text-capitalize ${
                              active ? "btn-primary" : "btn-outline-secondary"
                            }`}
                          >
                            {role}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Evaluation Questions */}
              {survey.questions.map((q, idx) => {
                const currentVal = answers[q.id];
                return (
                  <div key={q.id} className="card">
                    <div className="card-body p-4">
                      <label className="form-label fw-semibold d-block mb-3">
                        <span className="text-muted font-monospace small me-2">Q{idx + 1}.</span>
                        {q.text}
                        {q.required && <span className="text-danger ms-1">*</span>}
                      </label>

                      {q.type === "rating_1_to_5" && (
                        <div className="row g-2">
                          {[1, 2, 3, 4, 5].map((rating) => {
                            const isSelected = Number(currentVal) === rating;
                            return (
                              <div className="col" key={rating}>
                                <button
                                  type="button"
                                  aria-label={`Rate ${rating} out of 5 (${RATING_LABELS[rating]})`}
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    setAnswers((prev) => ({ ...prev, [q.id]: rating }))
                                  }
                                  className={`btn w-100 py-2 px-1 d-flex flex-column align-items-center justify-content-center ${
                                    isSelected ? "btn-primary" : "btn-outline-secondary"
                                  }`}
                                >
                                  <span className="fw-semibold d-flex align-items-center gap-1">
                                    {rating}
                                    <i
                                      className={`bi ${
                                        isSelected ? "bi-star-fill" : "bi-star"
                                      } small`}
                                      aria-hidden="true"
                                    />
                                  </span>
                                  <span
                                    className="d-none d-sm-inline mt-1"
                                    style={{ fontSize: "0.6875rem" }}
                                  >
                                    {RATING_LABELS[rating]}
                                  </span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.type === "multiple_choice" && (
                        <div className="d-flex flex-column gap-2">
                          {(q.options && q.options.length > 0
                            ? q.options
                            : ["Very Satisfied", "Satisfied", "Neutral", "Needs Improvement"]
                          ).map((opt) => {
                            const isSelected = currentVal === opt;
                            const inputId = `q-${q.id}-${opt.replace(/\W+/g, "_")}`;
                            return (
                              <label
                                key={opt}
                                htmlFor={inputId}
                                className={`border rounded p-3 mb-0 d-flex align-items-center gap-2 ${
                                  isSelected
                                    ? "border-primary bg-primary bg-opacity-10 fw-medium"
                                    : "bg-white"
                                }`}
                                style={{ cursor: "pointer" }}
                              >
                                <input
                                  id={inputId}
                                  type="radio"
                                  name={`question-${q.id}`}
                                  checked={isSelected}
                                  onChange={() =>
                                    setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                  }
                                  className="form-check-input m-0 flex-shrink-0"
                                />
                                <span className="form-check-label small">{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {q.type === "open_text" && (
                        <textarea
                          rows={3}
                          required={q.required}
                          value={typeof currentVal === "string" ? currentVal : ""}
                          onChange={(e) =>
                            setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          placeholder="Share your feedback, highlights, or suggestions for improvement..."
                          className="form-control"
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {submitError && (
                <div role="alert" className="alert alert-danger d-flex align-items-center gap-2 mb-0">
                  <i className="bi bi-exclamation-triangle-fill flex-shrink-0" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* RA 10173 Privacy Notice & Submit */}
              <div className="card">
                <div className="card-body p-4 d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-3">
                  <p className="text-muted small mb-0">
                    Responses are anonymous and collected strictly for institutional event
                    evaluation under the Data Privacy Act of 2012 (RA 10173).
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn btn-primary flex-shrink-0"
                  >
                    {submitting ? (
                      <>
                        <span
                          className="spinner-border spinner-border-sm me-2"
                          role="status"
                          aria-hidden="true"
                        />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <i className="bi bi-check-circle me-2" aria-hidden="true" />
                        Submit Evaluation
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="bg-white border-top py-3 text-center small text-muted">
        CampusSync Institutional Governance &middot; Asia Pacific College
      </footer>
    </div>
  );
}
