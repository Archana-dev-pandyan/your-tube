
import Comments from "@/components/Comments";
import RelatedVideos from "@/components/RelatedVideos";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useUser } from "@/lib/AuthContext";
import VideoInfo from "@/components/VideoInfo";
import Videoplayer from "@/components/Videoplayer";
import axiosInstance from "@/lib/axiosinstance";
import { useRouter } from "next/router";
import React, { useEffect, useState } from "react";

const WatchPage = () => {
  const router = useRouter();
  const { id } = router.query;

  const [allVideos, setAllVideos] = useState<any[]>([]);
  const [currentVideo, setCurrentVideo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [theater, setTheater] = useState(false);
    const { user } = useUser();
  const [access, setAccess] = useState<any>(null);

  useEffect(() => {
    if (!router.isReady) return;

    const fetchVideo = async () => {
      try {
        const res = await axiosInstance.get("/video/getall");

        const fetchedVideos = Array.isArray(res.data) ? res.data : [];

        setAllVideos(fetchedVideos);

        const selectedVideo = fetchedVideos.find(
          (vid: any) => vid._id === id
        );

        setCurrentVideo(selectedVideo || null);
      } catch (error) {
        console.error("Error fetching video:", error);
        setCurrentVideo(null);
      } finally {
        setLoading(false);
      }
    };

    fetchVideo();
  }, [router.isReady, id]);

    useEffect(() => {
    if (!currentVideo?._id) return;
    let cancelled = false;
    setAccess(null);
    axiosInstance
      .get(`/video/access/${currentVideo._id}`)
      .then((r) => { if (!cancelled) setAccess(r.data); })
      .catch(() => {
        if (!cancelled) setAccess({ allowed: !currentVideo.locked, filepath: currentVideo.filepath });
      });
    return () => { cancelled = true; };
  }, [currentVideo?._id, user?._id]);

  if (loading) {
    return <div>Loading video...</div>;
  }

  if (!currentVideo) {
    return <div>Video not found.</div>;
  }

      const relatedVideos = allVideos.filter(
    (vid) => vid._id !== currentVideo._id
  );
  const nextVideo = relatedVideos[0] || null;

  return (
    <div className="min-h-screen bg-white">
      <div className="max-w-7xl mx-auto p-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div
            className={`${
              theater ? "lg:col-span-3" : "lg:col-span-2"
            } space-y-4`}
          >
                      
{access === null ? (
  <div className="flex aspect-video items-center justify-center rounded-lg bg-black text-white">
    Loading...
  </div>
) : !access.allowed ? (
  <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg bg-black p-6 text-center text-white">
    <p className="text-lg font-semibold">
      This is a {access.requiredPlan} plan video
    </p>
    <p className="text-sm opacity-80">
      {user ? "Upgrade your plan to watch it." : "Sign in and upgrade to watch it."}
    </p>
    <Link href="/subscription">
      <Button>View plans</Button>
    </Link>
  </div>
) : access.fileMissing ? (
  <div className="flex aspect-video items-center justify-center rounded-lg bg-black p-6 text-center text-white">
    This video's file is not available on the server right now.
  </div>
) : (
  <Videoplayer
    key={currentVideo._id}
    video={{ ...currentVideo, filepath: access.filepath || currentVideo.filepath }}
    freeLimit={
      access.freeLimitSeconds
        ? { limit: access.freeLimitSeconds, watched: access.watchedSeconds }
        : null
    }
    nextVideo={nextVideo}
    onNext={() => nextVideo && router.push(`/watch/${nextVideo._id}`)}
    theater={theater}
    onTheaterChange={setTheater}
  />
)}


            <VideoInfo video={currentVideo} />

            <Comments videoId={currentVideo._id} />
          </div>

          <div className={`space-y-4 ${theater ? "lg:col-span-3" : ""}`}>
            <RelatedVideos videos={relatedVideos} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default WatchPage;