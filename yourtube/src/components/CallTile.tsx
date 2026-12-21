import { useEffect, useRef, useState } from "react";
import { Hand, MicOff, Signal, VideoOff } from "lucide-react";

type Props = {
  stream: MediaStream | null;
  name: string;
  micOn: boolean;
  camOn: boolean;
  handRaised?: boolean;
  isLocal?: boolean;
  sharing?: boolean;
  quality?: "good" | "fair" | "poor" | null;
  role?: string;
};

const qualityColor = { good: "text-green-400", fair: "text-yellow-400", poor: "text-red-500" };

export default function CallTile({
  stream, name, micOn, camOn, handRaised, isLocal, sharing, quality, role,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [speaking, setSpeaking] = useState(false);
  const audioCount = stream?.getAudioTracks().length ?? 0;

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  // speaking indicator: measure the loudness of this stream's audio
  useEffect(() => {
    if (!stream || audioCount === 0) {
      setSpeaking(false);
      return;
    }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;

    const ctx = new Ctx();
    const source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const timer = setInterval(() => {
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      setSpeaking(avg > 18);
    }, 200);

    return () => {
      clearInterval(timer);
      source.disconnect();
      ctx.close().catch(() => {});
    };
  }, [stream, audioCount]);

  const showVideo = (camOn || sharing) && !!stream;
  const isSpeaking = speaking && micOn;

  return (
    <div
      className={`relative aspect-video overflow-hidden rounded-lg bg-neutral-800 ring-2 ${
        isSpeaking ? "ring-green-500" : "ring-transparent"
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`h-full w-full ${sharing ? "object-contain" : "object-cover"} ${
          isLocal && !sharing ? "-scale-x-100" : ""
        } ${showVideo ? "" : "invisible"}`}
      />

      {!showVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-neutral-600 text-3xl font-semibold">
            {name?.[0]?.toUpperCase() || "U"}
          </div>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-xs">
        {!micOn && <MicOff className="h-4 w-4 text-red-400" />}
                {!camOn && !sharing && <VideoOff className="h-4 w-4 text-red-400" />} 
        <span className="truncate">
          {name}
          {isLocal ? " (You)" : ""}
          {role ? ` · ${role}` : ""}
        </span>
        <span className="flex-1" />
        {quality && <Signal className={`h-4 w-4 ${qualityColor[quality]}`} />}
      </div>

      {handRaised && (
        <div className="absolute right-2 top-2 rounded-full bg-yellow-400 p-1.5 text-black">
          <Hand className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}