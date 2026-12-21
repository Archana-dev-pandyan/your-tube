const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000";

// a Cloudinary link is used as-is, an old local path is attached to the backend address
export const mediaUrl = (path?: string | null): string => {
  if (!path) return "";
  const clean = path.replace(/\\/g, "/");
  if (/^https?:\/\//i.test(clean)) return clean;
  return `${BACKEND_URL}/${clean.replace(/^\/+/, "")}`;
};