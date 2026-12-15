"use client";

import {
  ChangeEvent,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Camera,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import type { DiaryPhoto } from "@/lib/entries";

export interface PhotoGalleryHandle {
  openFilePicker: () => void;
}

interface PhotoGalleryProps {
  entryId: number;
  photos: DiaryPhoto[];
  onUploadingChange?: (uploading: boolean) => void;
  onPhotoAdded: (photo: DiaryPhoto) => void;
  onPhotoUpdated: (photo: DiaryPhoto) => void;
  onPhotoDeleted: (photoId: number) => void;
}

export const MAX_PHOTOS_PER_NOTE = 6;
const MAX_DIMENSION = 1400;

/**
 * Compresses large camera photos in the browser (max 1400px, JPEG 0.82)
 * so uploads stay fast (~150-300 KB) and never hit Vercel's 4.5 MB body limit.
 */
async function compressImageIfNeeded(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  if (file.size <= 260 * 1024) return file;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        if (width >= height) {
          height = Math.round((height * MAX_DIMENSION) / width);
          width = MAX_DIMENSION;
        } else {
          width = Math.round((width * MAX_DIMENSION) / height);
          height = MAX_DIMENSION;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "") || "foto";
          resolve(
            new File([blob], `${baseName}.jpg`, {
              type: "image/jpeg",
            })
          );
        },
        "image/jpeg",
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

const PhotoGallery = forwardRef<PhotoGalleryHandle, PhotoGalleryProps>(
  function PhotoGallery(
    {
      entryId,
      photos,
      onUploadingChange,
      onPhotoAdded,
      onPhotoUpdated,
      onPhotoDeleted,
    },
    ref
  ) {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [lightboxPhoto, setLightboxPhoto] = useState<DiaryPhoto | null>(null);
    const [captionDrafts, setCaptionDrafts] = useState<Record<number, string>>(
      {}
    );
    const [deletingId, setDeletingId] = useState<number | null>(null);

    useEffect(() => {
      setError(null);
      setExpanded(false);
    }, [entryId]);

    useEffect(() => {
      onUploadingChange?.(uploading);
    }, [uploading, onUploadingChange]);

    useImperativeHandle(ref, () => ({
      openFilePicker: () => {
        fileInputRef.current?.click();
      },
    }));

    async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
      const files = Array.from(e.target.files ?? []);
      e.target.value = "";
      if (files.length === 0) return;

      setError(null);
      const remainingSlots = MAX_PHOTOS_PER_NOTE - photos.length;
      if (remainingSlots <= 0) {
        setError(`Máximo ${MAX_PHOTOS_PER_NOTE} fotos por página.`);
        return;
      }

      const toUpload = files.slice(0, remainingSlots);
      setUploading(true);

      try {
        for (const rawFile of toUpload) {
          const file = await compressImageIfNeeded(rawFile);
          const formData = new FormData();
          formData.append("file", file);

          const res = await fetch(`/api/entries/${entryId}/photos`, {
            method: "POST",
            body: formData,
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setError(data.error || "No se pudo subir una de las fotos.");
            break;
          }

          if (data.photo) {
            setExpanded(true);
            onPhotoAdded(data.photo as DiaryPhoto);
          }
        }
      } catch {
        setError("Error de conexión al subir la foto.");
      } finally {
        setUploading(false);
      }
    }

    async function saveCaption(photo: DiaryPhoto) {
      const nextCaption = (captionDrafts[photo.id] ?? photo.caption).trim();
      if (nextCaption === photo.caption) return;

      try {
        const res = await fetch(`/api/photos/${photo.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ caption: nextCaption }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.photo) {
          onPhotoUpdated(data.photo as DiaryPhoto);
        }
      } catch {
        // ignore transient caption errors
      }
    }

    async function handleDelete(photoId: number) {
      if (deletingId === photoId) return;
      setDeletingId(photoId);
      try {
        const res = await fetch(`/api/photos/${photoId}`, {
          method: "DELETE",
        });
        if (res.ok) {
          onPhotoDeleted(photoId);
          if (lightboxPhoto?.id === photoId) {
            setLightboxPhoto(null);
          }
        }
      } finally {
        setDeletingId(null);
      }
    }

    const showStrip = uploading || Boolean(error) || photos.length > 0;

    return (
      <>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
          multiple
          onChange={handleFileChange}
          className="hidden"
        />

        {showStrip && (
          <section
            className="mb-5 p-3 rounded-xl border space-y-2.5"
            style={{
              backgroundColor: "var(--paper-sidebar)",
              borderColor: "var(--rule-color)",
            }}
          >
            {uploading && (
              <span
                className="inline-flex items-center gap-2 text-xs"
                style={{ color: "var(--ink-secondary)" }}
              >
                <Loader2
                  className="w-3.5 h-3.5 animate-spin"
                  style={{ color: "var(--accent)" }}
                />
                Optimizando y guardando foto...
              </span>
            )}

            {error && (
              <p
                role="alert"
                className="text-xs px-3 py-2 rounded-lg border"
                style={{
                  backgroundColor: "rgba(180, 62, 50, 0.08)",
                  borderColor: "rgba(180, 62, 50, 0.25)",
                  color: "#9A342A",
                }}
              >
                {error}
              </p>
            )}

            {photos.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    aria-expanded={expanded}
                    className="flex-1 flex items-center justify-between gap-2 py-0.5 text-left cursor-pointer hover:opacity-80"
                  >
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-medium"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      <Camera
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: "var(--accent)" }}
                      />
                      <span>
                        {photos.length === 1
                          ? "1 foto"
                          : `${photos.length} fotos`}
                      </span>
                    </span>
                    <span
                      className="inline-flex items-center gap-1 text-[11px]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      <span>{expanded ? "Recoger" : "Desplegar"}</span>
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {expanded && photos.length < MAX_PHOTOS_PER_NOTE && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--paper-bg)",
                        borderColor: "var(--rule-color)",
                        color: "var(--accent)",
                      }}
                    >
                      <ImagePlus className="w-3 h-3" />
                      <span>Añadir</span>
                    </button>
                  )}
                </div>

                {expanded && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                    {photos.map((photo) => {
                      const draftCaption =
                        captionDrafts[photo.id] ?? photo.caption;
                      return (
                        <figure
                          key={photo.id}
                          className="group relative rounded-lg p-2 pb-2.5 border transition-transform"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            borderColor: "var(--rule-color)",
                            boxShadow: "0 4px 12px rgba(45, 34, 22, 0.08)",
                          }}
                        >
                          <div className="relative aspect-square rounded-md overflow-hidden bg-black/5">
                            <button
                              type="button"
                              onClick={() => setLightboxPhoto(photo)}
                              className="w-full h-full block cursor-pointer"
                              aria-label={`Ver foto ${photo.caption || photo.originalName}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={photo.url}
                                alt={photo.caption || photo.originalName}
                                loading="lazy"
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            </button>

                            <button
                              type="button"
                              disabled={deletingId === photo.id}
                              onClick={() => void handleDelete(photo.id)}
                              aria-label="Eliminar foto"
                              title="Eliminar foto"
                              className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center bg-black/55 text-white backdrop-blur-xs sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <input
                            type="text"
                            value={draftCaption}
                            onChange={(e) =>
                              setCaptionDrafts((prev) => ({
                                ...prev,
                                [photo.id]: e.target.value,
                              }))
                            }
                            onBlur={() => void saveCaption(photo)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.currentTarget.blur();
                              }
                            }}
                            placeholder="Añadir nota..."
                            className="mt-2 w-full bg-transparent text-center font-serif-paper italic text-base sm:text-xs outline-none truncate"
                            style={{ color: "var(--ink-secondary)" }}
                          />
                        </figure>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Lightbox Modal */}
        {lightboxPhoto && (
          <div
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
            onClick={() => setLightboxPhoto(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Vista ampliada de la foto"
          >
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              aria-label="Cerrar vista ampliada"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div
              className="max-w-3xl max-h-[82dvh] flex flex-col items-center"
              onClick={(e) => e.stopPropagation()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.caption || lightboxPhoto.originalName}
                className="max-h-[75dvh] max-w-full rounded-lg object-contain shadow-2xl"
              />
              {lightboxPhoto.caption && (
                <p className="mt-3 text-white/90 font-serif-paper italic text-base text-center">
                  {lightboxPhoto.caption}
                </p>
              )}
            </div>
          </div>
        )}
      </>
    );
  }
);

export default PhotoGallery;
