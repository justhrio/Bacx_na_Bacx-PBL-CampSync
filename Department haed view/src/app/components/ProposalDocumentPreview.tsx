import { useEffect, useMemo, useState } from "react";
import type { StoredEventDocumentMeta } from "../../lib/aiClient";
import {
  carriedAttachmentToBlobUrl,
  type CarriedAttachmentFile,
} from "../../lib/proposalAttachments";
import { supabase } from "../../lib/supabase";

interface ResolvedDocItem {
  key: string;
  name: string;
  mimeType: string;
  size?: number;
  url: string | null;
  isBlob: boolean;
}

function isImageMimeOrName(mime: string, name: string): boolean {
  const m = mime.toLowerCase();
  const n = name.toLowerCase();
  return (
    m.startsWith("image/") ||
    n.endsWith(".png") ||
    n.endsWith(".jpg") ||
    n.endsWith(".jpeg") ||
    n.endsWith(".webp")
  );
}

function isPdfMimeOrName(mime: string, name: string): boolean {
  const m = mime.toLowerCase();
  const n = name.toLowerCase();
  return m === "application/pdf" || n.endsWith(".pdf");
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ProposalDocumentPreview({
  carriedFiles = [],
  remoteDocs = [],
  documentBucket,
  documentPath,
  waiverPath,
  compact = false,
  title = "Submitted Proposal Files",
}: {
  carriedFiles?: CarriedAttachmentFile[];
  remoteDocs?: StoredEventDocumentMeta[];
  documentBucket?: string;
  documentPath?: string;
  waiverPath?: string;
  compact?: boolean;
  title?: string;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(100);

  const items: ResolvedDocItem[] = useMemo(() => {
    const out: ResolvedDocItem[] = [];

    if (carriedFiles.length > 0) {
      carriedFiles.forEach((att, idx) => {
        const hasRemote = Boolean(att.storageUrl);
        const url = hasRemote ? att.storageUrl! : carriedAttachmentToBlobUrl(att);
        out.push({
          key: `carried-${idx}-${att.name}`,
          name: att.name,
          mimeType: att.mimeType || "application/pdf",
          size: att.size,
          url,
          isBlob: Boolean(url && !hasRemote),
        });
      });
    } else if (remoteDocs.length > 0) {
      remoteDocs.forEach((doc) => {
        out.push({
          key: `remote-${doc.index}-${doc.filename}`,
          name: doc.filename,
          mimeType: doc.mimeType || "application/pdf",
          size: doc.size,
          url: doc.downloadUrl,
          isBlob: false,
        });
      });
    } else {
      const bucket = documentBucket || "proposal-documents";
      const storagePaths = [documentPath, waiverPath].filter(Boolean) as string[];
      storagePaths.forEach((p, idx) => {
        const { data } = supabase.storage.from(bucket).getPublicUrl(p);
        const name = p.split("/").pop() || `Document_${idx + 1}.pdf`;
        out.push({
          key: `storage-${idx}-${p}`,
          name,
          mimeType: name.toLowerCase().endsWith(".png")
            ? "image/png"
            : name.toLowerCase().endsWith(".jpg") || name.toLowerCase().endsWith(".jpeg")
            ? "image/jpeg"
            : "application/pdf",
          url: data?.publicUrl || null,
          isBlob: false,
        });
      });
    }

    return out;
  }, [carriedFiles, remoteDocs, documentBucket, documentPath, waiverPath]);

  useEffect(() => {
    return () => {
      items.forEach((item) => {
        if (item.isBlob && item.url) {
          URL.revokeObjectURL(item.url);
        }
      });
    };
  }, [items]);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(0);
    }
  }, [items.length, activeIndex]);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [zoomOpen]);

  const current = items[activeIndex] || null;
  const currentIsImage = current ? isImageMimeOrName(current.mimeType, current.name) : false;
  const currentIsPdf = current ? isPdfMimeOrName(current.mimeType, current.name) : false;
  const previewHeight = compact ? 300 : 400;

  const openModal = () => {
    setZoomScale(100);
    setZoomOpen(true);
  };

  if (items.length === 0) {
    return (
      <div className={compact ? "border rounded p-3 bg-light small text-muted" : "card"}>
        {!compact && (
          <div className="card-header">
            <h3 className="h6 card-title mb-0 fw-semibold">{title}</h3>
          </div>
        )}
        <div className={compact ? "" : "card-body small text-muted"}>
          No proposal documents were attached to this submission.
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={compact ? "border rounded bg-white overflow-hidden" : "card"}>
        <div
          className={
            compact
              ? "px-3 py-2 border-bottom bg-light d-flex flex-wrap justify-content-between align-items-center gap-2"
              : "card-header d-flex flex-wrap justify-content-between align-items-center gap-2"
          }
        >
          <div className="min-w-0">
            <h3 className="h6 card-title mb-0 fw-semibold">
              {title}{" "}
              <span className="text-muted fw-normal small tabular-nums">({items.length})</span>
            </h3>
            {current && (
              <small className="text-muted d-block text-truncate">
                {current.name}
                {current.size ? ` · ${formatBytes(current.size)}` : ""}
              </small>
            )}
          </div>

          {current?.url && (
            <div className="d-flex flex-wrap align-items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={openModal}
                className="btn btn-sm btn-outline-primary"
              >
                <i className="bx bx-zoom-in me-1" aria-hidden="true" />
                View Full
              </button>
              <a
                href={current.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline-secondary"
              >
                <i className="bx bx-link-external me-1" aria-hidden="true" />
                Open Tab
              </a>
            </div>
          )}
        </div>

        {items.length > 1 && (
          <div className="cs-doc-tab-strip" role="tablist" aria-label="Attached proposal files">
            {items.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveIndex(idx)}
                  className={`cs-tab-btn${active ? " active" : ""}`}
                >
                  <span className="text-truncate" style={{ maxWidth: 210 }}>
                    {idx + 1}. {item.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className={compact ? "p-2 p-md-3" : "card-body"}>
          {!current?.url ? (
            <div className="border rounded bg-light p-4 text-center small text-muted">
              Inline preview is unavailable for this file because it exceeded inline size limits.
            </div>
          ) : currentIsImage ? (
            <div className="cs-doc-preview-box">
              <button
                type="button"
                onClick={openModal}
                className="border-0 bg-transparent p-0 d-block w-100"
                style={{ cursor: "zoom-in" }}
                aria-label={`Zoom in on ${current.name}`}
              >
                <img
                  src={current.url}
                  alt={current.name}
                  className="img-fluid rounded mx-auto d-block"
                  style={{ maxHeight: previewHeight, width: "auto" }}
                />
              </button>
            </div>
          ) : currentIsPdf ? (
            <div className="cs-doc-preview-box p-0 overflow-hidden position-relative">
              <iframe
                title={current.name}
                src={`${current.url}#toolbar=0&navpanes=0&view=FitH`}
                className="w-100 d-block border-0 bg-white"
                style={{ height: previewHeight }}
              />
            </div>
          ) : (
            <div className="border rounded bg-light p-4 text-center small">
              <div className="fw-medium text-heading mb-2">{current.name}</div>
              <a
                href={current.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-primary"
              >
                Open Document
              </a>
            </div>
          )}

          {current?.url && (
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
              <small className="text-muted">
                {currentIsImage
                  ? "Click the document preview or View Full to zoom in."
                  : "Scroll inside the preview or click View Full for full-screen inspection."}
              </small>
              <a
                href={current.url}
                download={current.name}
                className="small text-decoration-none fw-medium"
              >
                Download File
              </a>
            </div>
          )}
        </div>
      </div>

      {zoomOpen && current?.url && (
        <div
          className="metis-react-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Full document preview: ${current.name}`}
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content">
              <div className="modal-header">
                <div className="min-w-0 me-3">
                  <h3 className="h6 modal-title mb-0 fw-semibold text-truncate">{current.name}</h3>
                  {current.size ? (
                    <small className="text-muted tabular-nums">{formatBytes(current.size)}</small>
                  ) : null}
                </div>

                <div className="d-flex flex-wrap align-items-center gap-2 flex-shrink-0">
                  {currentIsImage && (
                    <div className="btn-group btn-group-sm" role="group" aria-label="Zoom controls">
                      <button
                        type="button"
                        onClick={() => setZoomScale((s) => Math.max(50, s - 25))}
                        className="btn btn-outline-secondary"
                        aria-label="Zoom out"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomScale(100)}
                        className="btn btn-outline-secondary tabular-nums"
                      >
                        {zoomScale}%
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomScale((s) => Math.min(225, s + 25))}
                        className="btn btn-outline-secondary"
                        aria-label="Zoom in"
                      >
                        +
                      </button>
                    </div>
                  )}

                  <a
                    href={current.url}
                    download={current.name}
                    className="btn btn-sm btn-outline-secondary"
                  >
                    Download
                  </a>
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-outline-primary"
                  >
                    Open in New Tab
                  </a>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={() => setZoomOpen(false)}
                    aria-label="Close document preview"
                  />
                </div>
              </div>

              <div className="modal-body bg-light p-2 p-md-3">
                {currentIsImage ? (
                  <div className="cs-doc-zoom-canvas">
                    <img
                      src={current.url}
                      alt={current.name}
                      style={{
                        width: `${zoomScale}%`,
                        maxWidth: "none",
                        height: "auto",
                      }}
                      className="d-block mx-auto bg-white rounded border"
                    />
                  </div>
                ) : (
                  <iframe
                    title={`Full preview: ${current.name}`}
                    src={current.url}
                    className="w-100 border rounded bg-white d-block"
                    style={{ height: "78vh" }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default ProposalDocumentPreview;
