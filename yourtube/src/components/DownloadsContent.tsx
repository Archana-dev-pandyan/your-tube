"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000";

const formatSize = (bytes?: number) =>
  bytes ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : "-";

const statusStyle: Record<string, string> = {
  completed: "bg-green-100 text-green-700",
  started: "bg-yellow-100 text-yellow-700",
  interrupted: "bg-orange-100 text-orange-700",
  failed: "bg-red-100 text-red-700",
};

export default function DownloadsContent() {
  const { user } = useUser();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    const load = async () => {
      try {
        const res = await axiosInstance.get("/download/mine");
        setData(res.data);
      } catch (error) {
        console.error("Error loading downloads:", error);
        setData({ downloads: [] });
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [user]);

  if (loading) return <div>Loading downloads...</div>;

  if (!user) {
    return (
      <div className="text-center py-12">
        <Download className="w-16 h-16 mx-auto text-gray-400 mb-4" />
        <h2 className="text-xl font-semibold mb-2">Your downloads</h2>
        <p className="text-gray-600">Sign in to see your downloaded videos.</p>
      </div>
    );
  }

  const unlimited = (data?.dailyLimit || 0) > 1000;
  const downloads: any[] = data?.downloads || [];

  return (
    <div className="space-y-4">
      {/* Plan + remaining quota */}
      <div className="rounded-lg border p-4 text-sm">
        <p>
          Current plan:{" "}
          <span className="font-semibold uppercase">{data?.plan}</span>
        </p>
        <p>
          Downloads remaining today:{" "}
          <span className="font-semibold">
            {unlimited
              ? "Unlimited"
              : `${data?.remaining} of ${data?.dailyLimit}`}
          </span>
        </p>
      </div>

      {downloads.length === 0 ? (
        <div className="text-center py-12">
          <Download className="w-16 h-16 mx-auto text-gray-400 mb-4" />
          <h2 className="text-xl font-semibold mb-2">No downloads yet</h2>
          <p className="text-gray-600">Videos you download will appear here.</p>
        </div>
      ) : (
        downloads.map((item) => {
          const path = item.filepath?.replace(/\\/g, "/");
          const videoUrl = path ? `${BACKEND_URL}/${path}` : "";

          return (
            <div key={item.id} className="flex gap-4 group">
              <Link href={`/watch/${item.videoId}`} className="flex-shrink-0">
                <div className="relative w-40 aspect-video bg-gray-100 rounded overflow-hidden">
                  {videoUrl && (
                    <video
                      src={videoUrl}
                      className="w-full h-full object-cover"
                      preload="metadata"
                      muted
                    />
                  )}
                </div>
              </Link>

              <div className="flex-1 min-w-0">
                <h3 className="font-medium text-sm line-clamp-2 mb-1">
                  {item.title || "Untitled video"}
                </h3>
                <p className="text-sm text-gray-600">
                  {new Date(item.downloadedAt).toLocaleString()}
                </p>
                <p className="text-sm text-gray-600">
                  {formatSize(item.fileSize)} • Plan used:{" "}
                  <span className="capitalize">{item.planUsed}</span>
                </p>
              </div>

              <span
                className={`h-fit rounded px-2 py-1 text-xs capitalize ${
                  statusStyle[item.status] || "bg-gray-100"
                }`}
              >
                {item.status}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}