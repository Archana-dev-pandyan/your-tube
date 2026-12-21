import { useCallback, useEffect, useRef, useState } from "react";
import {
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { mediaUrl } from "@/lib/media";

interface VideoPlayerProps {
  video: {
    _id: string;
    videotitle: string;
    filepath: string;
    filename: string;
    subtitles?: { label: string; srclang: string; src: string }[];
  };
  nextVideo?: { _id: string; videotitle: string } | null;
  onNext?: () => void;
  theater?: boolean;
  onTheaterChange?: (value: boolean) => void;
  freeLimit?: { limit: number; watched: number } | null;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];
const COMPLETE_PERCENT = 90; // watched % at which a video counts as completed
const SAVE_EVERY_MS = 5000;
const AUTOPLAY_SECONDS = 5;
const CONTROLS_HIDE_MS = 3000;
const BUTTON_SEEK = 10;
const ARROW_SEEK = 10;
const SHIFT_SEEK = 30;

const clamp = (n: number, min: number, max: number) =>
  Math.min(Math.max(n, min), max);

const fmt = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
};

export default function VideoPlayer({
  video,
  nextVideo,
  onNext,
  theater = false,
  onTheaterChange,
  freeLimit,
}: VideoPlayerProps) {
  const { user } = useUser();

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const lastSaveRef = useRef(0);
  const resumeRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const lastPointerRef = useRef({ x: -1, y: -1 });
  const speedMenuRef = useRef(false);
  const actions = useRef<any>({});

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [hover, setHover] = useState<{ x: number; width: number; time: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [hasSubtitles, setHasSubtitles] = useState(false);
  const [subtitlesOn, setSubtitlesOn] = useState(false);
  const [quality, setQuality] = useState("");
  const [notice, setNotice] = useState("");
  const [limitReached, setLimitReached] = useState(
    !!freeLimit && freeLimit.watched >= freeLimit.limit
  );

  const limitRef = useRef(limitReached);
  limitRef.current = limitReached;
  speedMenuRef.current = showSpeedMenu;

  const videoUrl = mediaUrl(video?.filepath);
  const LS_KEY = `yt-progress-${video._id}`;

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(""), 3500);
  };

  // ---------- progress saving ----------
  const saveProgress = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !v.duration || !Number.isFinite(v.duration)) return;

    localStorage.setItem(LS_KEY, String(v.currentTime));
    if (!user) return;

    try {
      await axiosInstance.post(`/progress/${video._id}`, {
        position: v.currentTime,
        duration: v.duration,
      });
    } catch (error) {
      console.error("Progress save failed:", error);
    }
  }, [user, video._id, LS_KEY]);

  // ---------- resume ----------
  const applyResume = () => {
    const v = videoRef.current;
    const pos = resumeRef.current;
    if (v && pos && v.duration && pos > 1 && pos < v.duration - 1) {
      v.currentTime = pos;
      setCurrent(pos);
      flash(`Resumed from ${fmt(pos)}`);
    }
    resumeRef.current = null;
  };

  useEffect(() => {
    let active = true;
    resumeRef.current = null;

    const load = async () => {
      let pos = Number(localStorage.getItem(LS_KEY)) || 0;

      if (user) {
        try {
          const res = await axiosInstance.get(`/progress/${video._id}`);
          if (res.data?.position) pos = res.data.position;
          if (res.data?.completed) setCompleted(true);
        } catch {
          /* fall back to the local value */
        }
      }

      if (!active) return;
      resumeRef.current = pos;
      const v = videoRef.current;
      if (v && v.readyState >= 1) applyResume();
    };

    load();
    return () => {
      active = false;
    };
  }, [video._id, user?._id]);

  // save when leaving the page or switching videos
  useEffect(() => {
    const v = videoRef.current;
    return () => {
      if (v && v.duration && Number.isFinite(v.duration) && v.currentTime > 0) {
        localStorage.setItem(LS_KEY, String(v.currentTime));
        if (user) {
          axiosInstance
            .post(`/progress/${video._id}`, {
              position: v.currentTime,
              duration: v.duration,
            })
            .catch(() => {});
        }
      }
    };
  }, [video._id, user?._id]);

  // restore saved volume and mute state
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const savedVol = localStorage.getItem("yt-volume");
    const savedMuted = localStorage.getItem("yt-muted") === "true";

    if (savedVol !== null) {
      const vol = clamp(Number(savedVol), 0, 1);
      v.volume = vol;
      setVolume(vol);
    }
    v.muted = savedMuted;
    setMuted(savedMuted);
  }, [videoUrl]);

  // ---------- controls auto-hide ----------
  const showControls = () => {
    lastActivityRef.current = Date.now();
    setControlsVisible(true);
  };

  // the browser sends fake "mouse moved" events when the element under a still
  // cursor changes, so only count real movement
  const onPointerActivity = (e: React.MouseEvent) => {
    const dx = Math.abs(e.clientX - lastPointerRef.current.x);
    const dy = Math.abs(e.clientY - lastPointerRef.current.y);
    if (dx < 3 && dy < 3) return;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    showControls();
  };

  // one check every half second: hide after 3 s without activity while playing
  useEffect(() => {
    const timer = setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || v.ended) return;

      if (draggingRef.current || speedMenuRef.current) {
        lastActivityRef.current = Date.now();
        return;
      }
      if (Date.now() - lastActivityRef.current >= CONTROLS_HIDE_MS) {
        setControlsVisible(false);
      }
    }, 500);
    return () => clearInterval(timer);
  }, []);

  // ---------- actions ----------
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const seekBy = (seconds: number) => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    v.currentTime = clamp(v.currentTime + seconds, 0, v.duration);
    setCurrent(v.currentTime);
  };

  const changeVolume = (value: number) => {
    const v = videoRef.current;
    if (!v) return;
    const vol = clamp(value, 0, 1);
    v.volume = vol;
    v.muted = vol === 0;
    setVolume(vol);
    setMuted(vol === 0);
    localStorage.setItem("yt-volume", String(vol));
    localStorage.setItem("yt-muted", String(vol === 0));
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    if (!v.muted && v.volume === 0) {
      v.volume = 0.5;
      setVolume(0.5);
      localStorage.setItem("yt-volume", "0.5");
    }
    setMuted(v.muted);
    localStorage.setItem("yt-muted", String(v.muted));
  };

  const applySpeed = (rate: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = rate;
    setSpeed(rate);
    setShowSpeedMenu(false);
  };

  const stepSpeed = (direction: 1 | -1) => {
    const idx = SPEEDS.indexOf(speed);
    applySpeed(SPEEDS[clamp(idx + direction, 0, SPEEDS.length - 1)]);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else containerRef.current?.requestFullscreen().catch(() => {});
  };

  const togglePip = () => {
    const v = videoRef.current;
    if (!v) return;
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    else if (document.pictureInPictureEnabled) v.requestPictureInPicture().catch(() => {});
  };

  const toggleSubtitles = () => {
    const v = videoRef.current;
    if (!v || v.textTracks.length === 0) {
      flash("No subtitles available for this video");
      return;
    }
    const turnOn = !subtitlesOn;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = turnOn && i === 0 ? "showing" : "hidden";
    }
    setSubtitlesOn(turnOn);
  };

  const goNext = () => {
    if (nextVideo && onNext) onNext();
  };

  // keep the latest functions available to the single keyboard listener
  actions.current = {
    togglePlay, seekBy, changeVolume, toggleMute, stepSpeed, toggleFullscreen,
    togglePip, toggleSubtitles, goNext, volume, theater, onTheaterChange, showControls,
  };

  // ---------- keyboard shortcuts ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping =
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        !!target?.isContentEditable ||
        (tag === "INPUT" &&
          !["range", "checkbox", "radio", "button"].includes(
            (target as HTMLInputElement).type
          ));
      if (isTyping) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const a = actions.current;
      let handled = true;

      switch (e.key) {
        case " ":
        case "k":
        case "K":
          a.togglePlay();
          break;
        case "ArrowLeft":
          a.seekBy(e.shiftKey ? -SHIFT_SEEK : -ARROW_SEEK);
          break;
        case "ArrowRight":
          a.seekBy(e.shiftKey ? SHIFT_SEEK : ARROW_SEEK);
          break;
        case "j":
        case "J":
          a.seekBy(-BUTTON_SEEK);
          break;
        case "l":
        case "L":
          a.seekBy(BUTTON_SEEK);
          break;
        case "ArrowUp":
          a.changeVolume(a.volume + 0.1);
          break;
        case "ArrowDown":
          a.changeVolume(a.volume - 0.1);
          break;
        case "m":
        case "M":
          a.toggleMute();
          break;
        case ",":
        case "<":
          a.stepSpeed(-1);
          break;
        case ".":
        case ">":
          a.stepSpeed(1);
          break;
        case "p":
        case "P":
          a.togglePip();
          break;
        case "t":
        case "T":
          a.onTheaterChange?.(!a.theater);
          break;
        case "c":
        case "C":
          a.toggleSubtitles();
          break;
        case "f":
        case "F":
          a.toggleFullscreen();
          break;
        case "n":
        case "N":
          a.goNext();
          break;
        default:
          handled = false;
      }

      if (handled) {
        e.preventDefault();
        a.showControls();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // fullscreen and picture-in-picture state
  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);

    const v = videoRef.current;
    const onEnterPip = () => setIsPip(true);
    const onLeavePip = () => setIsPip(false);
    v?.addEventListener("enterpictureinpicture", onEnterPip);
    v?.addEventListener("leavepictureinpicture", onLeavePip);

    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      v?.removeEventListener("enterpictureinpicture", onEnterPip);
      v?.removeEventListener("leavepictureinpicture", onLeavePip);
    };
  }, []);

  // subtitle tracks that register after the metadata loads
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onAdd = () => setHasSubtitles(true);
    v.textTracks.addEventListener("addtrack", onAdd);
    return () => v.textTracks.removeEventListener("addtrack", onAdd);
  }, [videoUrl]);

  // autoplay countdown for the next video
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      goNext();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  // Free plan: report watched time every 5 seconds and stop at the daily limit
  useEffect(() => {
    if (!freeLimit || !playing) return;
    const timer = setInterval(async () => {
      try {
        const res = await axiosInstance.post("/video/watch-time", { seconds: 5 });
        if (res.data.limitReached) {
          videoRef.current?.pause();
          setLimitReached(true);
        }
      } catch {
        /* try again next tick */
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [freeLimit, playing]);

  // ---------- video element events ----------
  const updateBuffered = () => {
    const v = videoRef.current;
    if (!v) return;
    let end = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5) end = Math.max(end, v.buffered.end(i));
    }
    setBufferedEnd(end);
  };

  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    setDuration(v.duration);
    setQuality(v.videoHeight ? `${v.videoHeight}p` : "");
    setHasSubtitles(v.textTracks.length > 0);
    for (let i = 0; i < v.textTracks.length; i++) v.textTracks[i].mode = "hidden";
    setLoading(false);
    applyResume();
  };

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!draggingRef.current) setCurrent(v.currentTime);
    updateBuffered();

    if (v.duration && (v.currentTime / v.duration) * 100 >= COMPLETE_PERCENT) {
      setCompleted(true);
    }

    const now = Date.now();
    if (!v.paused && now - lastSaveRef.current > SAVE_EVERY_MS) {
      lastSaveRef.current = now;
      saveProgress();
    }
  };

  const onPlay = () => {
    if (limitRef.current) {
      videoRef.current?.pause();
      return;
    }
    setPlaying(true);
    setCountdown(null);
    // only one video may play at a time
    document.querySelectorAll("video").forEach((el) => {
      if (el !== videoRef.current && !el.paused) el.pause();
    });
    showControls();
  };

  const onPause = () => {
    setPlaying(false);
    setControlsVisible(true);
    saveProgress();
  };

  const onEnded = () => {
    setPlaying(false);
    setCompleted(true);
    setControlsVisible(true);
    saveProgress();
    if (nextVideo) setCountdown(AUTOPLAY_SECONDS);
  };

  // ---------- timeline ----------
  const readTimeline = (clientX: number) => {
    const rect = timelineRef.current!.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return { time: ratio * duration, x: clientX - rect.left, width: rect.width };
  };

  const onTimelineDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    setDragging(true);
    const t = readTimeline(e.clientX);
    if (videoRef.current) videoRef.current.currentTime = t.time;
    setCurrent(t.time);
  };

  const onTimelineMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    const t = readTimeline(e.clientX);
    setHover(t);
    if (previewRef.current && previewRef.current.readyState >= 1) {
      previewRef.current.currentTime = t.time;
    }
    if (draggingRef.current) {
      if (videoRef.current) videoRef.current.currentTime = t.time;
      setCurrent(t.time);
    }
  };

  const endDrag = () => {
    draggingRef.current = false;
    setDragging(false);
    showControls();
  };

  const onTimelineUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
    endDrag();
  };

  const progressPct = duration ? (current / duration) * 100 : 0;
  const bufferedPct = duration ? (bufferedEnd / duration) * 100 : 0;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const showUi = controlsVisible || !playing || showSpeedMenu || dragging;

  const btn =
    "p-1.5 sm:p-2 rounded-full text-white hover:bg-white/20 transition-colors flex items-center justify-center";

  return (
    <div
      ref={containerRef}
      className={`relative bg-black overflow-hidden select-none ${
        theater ? "" : "rounded-lg"
      } ${showUi ? "" : "player-idle"}`}
      style={{ aspectRatio: isFullscreen ? "auto" : "16 / 9" }}
      onMouseMove={onPointerActivity}
      onTouchStart={showControls}
      onMouseLeave={() => {
        if (playing && !showSpeedMenu) setControlsVisible(false);
      }}
    >
      <video
        ref={videoRef}
        key={videoUrl}
        src={videoUrl}
        className="w-full h-full object-contain"
        playsInline
        preload="metadata"
        crossOrigin={video.subtitles?.length ? "anonymous" : undefined}
        onClick={() => {
          setShowSpeedMenu(false);
          togglePlay();
        }}
        onDoubleClick={toggleFullscreen}
        onLoadedMetadata={onLoadedMetadata}
        onTimeUpdate={onTimeUpdate}
        onProgress={updateBuffered}
        onPlay={onPlay}
        onPause={onPause}
        onEnded={onEnded}
        onWaiting={() => setLoading(true)}
        onSeeking={() => setLoading(true)}
        onCanPlay={() => setLoading(false)}
        onPlaying={() => setLoading(false)}
      >
        {video.subtitles?.map((s) => (
          <track
            key={s.src}
            kind="subtitles"
            src={mediaUrl(s.src)}
            srcLang={s.srclang}
            label={s.label}
          />
        ))}
      </video>

      {/* daily watch limit (Free plan) */}
      {limitReached && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center text-white">
          <p className="text-lg font-semibold">Daily watch limit reached</p>
          <p className="text-sm opacity-80">
            The Free plan includes 30 minutes of watch time per day. Upgrade for unlimited viewing.
          </p>
          <a href="/subscription" className="rounded-full bg-white px-4 py-1.5 text-sm text-black">
            View plans
          </a>
        </div>
      )}

      {/* loading indicator */}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <Loader2 className="w-12 h-12 text-white animate-spin" />
        </div>
      )}

      {/* top-left badges */}
      <div className="absolute top-3 left-3 flex gap-2 pointer-events-none">
        {completed && (
          <span className="rounded bg-green-600/90 px-2 py-0.5 text-xs text-white">Completed</span>
        )}
        {notice && (
          <span className="rounded bg-black/70 px-2 py-0.5 text-xs text-white">{notice}</span>
        )}
      </div>

      {/* big play button when paused */}
      {!playing && !loading && countdown === null && !limitReached && (
        <button
          className="absolute inset-0 m-auto h-16 w-16 rounded-full bg-black/60 flex items-center justify-center"
          onClick={togglePlay}
          aria-label="Play"
        >
          <Play className="w-8 h-8 text-white fill-white" />
        </button>
      )}

      {/* next-video countdown */}
      {countdown !== null && nextVideo && (
        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 text-white">
          <p className="text-sm opacity-80">Up next</p>
          <p className="text-lg font-semibold text-center px-6 line-clamp-2">
            {nextVideo.videotitle}
          </p>
          <p className="text-3xl font-bold">{countdown}</p>
          <div className="flex gap-3">
            <button
              className="rounded-full bg-white px-4 py-1.5 text-sm text-black"
              onClick={() => {
                setCountdown(null);
                goNext();
              }}
            >
              Play now
            </button>
            <button
              className="rounded-full border border-white px-4 py-1.5 text-sm"
              onClick={() => setCountdown(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* controls */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 sm:px-3 pb-2 pt-10 transition-opacity duration-300 ${
          showUi ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseUp={() => (document.activeElement as HTMLElement | null)?.blur?.()}
      >
        {/* timeline */}
        <div
          ref={timelineRef}
          className="relative h-4 flex items-center cursor-pointer group/timeline touch-none"
          onPointerDown={onTimelineDown}
          onPointerMove={onTimelineMove}
          onPointerUp={onTimelineUp}
          onPointerCancel={endDrag}
          onPointerLeave={() => {
            if (!draggingRef.current) setHover(null);
          }}
        >
          <div className="relative w-full h-1 group-hover/timeline:h-1.5 bg-white/30 rounded transition-all">
            <div
              className="absolute inset-y-0 left-0 bg-white/50 rounded"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-red-600 rounded"
              style={{ width: `${progressPct}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-red-600"
              style={{ left: `${progressPct}%` }}
            />
          </div>

          {/* hover preview (frame + time) */}
          <div
            className="absolute bottom-6 -translate-x-1/2 pointer-events-none flex flex-col items-center gap-1"
            style={{
              left: hover ? clamp(hover.x, 85, Math.max(hover.width - 85, 85)) : 0,
              visibility: hover ? "visible" : "hidden",
            }}
          >
            <video
              ref={previewRef}
              src={videoUrl}
              muted
              preload="auto"
              className="w-40 aspect-video rounded border border-white/40 bg-black object-cover"
            />
            <span className="rounded bg-black/80 px-1.5 py-0.5 text-xs text-white">
              {fmt(hover?.time || 0)}
            </span>
          </div>
        </div>

        {/* buttons row */}
        <div className="flex items-center gap-0.5 sm:gap-1 text-white">
          <button className={btn} onClick={togglePlay} title="Play / Pause (space, k)">
            {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>

          <button className={btn} onClick={() => seekBy(-BUTTON_SEEK)} title="Back 10 seconds (j)">
            <RotateCcw className="w-5 h-5" />
          </button>
          <button className={btn} onClick={() => seekBy(BUTTON_SEEK)} title="Forward 10 seconds (l)">
            <RotateCw className="w-5 h-5" />
          </button>

          {nextVideo && (
            <button className={btn} onClick={goNext} title="Next video (n)">
              <SkipForward className="w-5 h-5" />
            </button>
          )}

          {/* volume */}
          <div className="flex items-center group/volume">
            <button className={btn} onClick={toggleMute} title="Mute (m)">
              <VolumeIcon className="w-5 h-5" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => changeVolume(Number(e.target.value))}
              className="hidden sm:block w-0 opacity-0 group-hover/volume:w-20 group-hover/volume:opacity-100 focus:w-20 focus:opacity-100 transition-all accent-white cursor-pointer"
              aria-label="Volume"
            />
          </div>

          {/* time */}
          <span className="ml-1 sm:ml-2 text-[11px] sm:text-xs tabular-nums whitespace-nowrap">
            {fmt(current)} / {fmt(duration)}
            <span className="hidden md:inline opacity-70"> · -{fmt(duration - current)}</span>
          </span>

          <div className="flex-1" />

          {quality && (
            <span className="hidden sm:inline rounded border border-white/40 px-1.5 text-xs">
              {quality}
            </span>
          )}

          {/* speed */}
          <div className="relative">
            <button
              className={`${btn} text-xs font-medium min-w-[2.25rem]`}
              onClick={() => setShowSpeedMenu((s) => !s)}
              title="Playback speed (, and .)"
            >
              {speed}x
            </button>
            {showSpeedMenu && (
              <div className="absolute bottom-11 right-0 rounded-md bg-black/90 py-1 text-sm text-white shadow-lg">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    className={`block w-full px-5 py-1.5 text-left hover:bg-white/20 ${
                      s === speed ? "font-bold text-red-400" : ""
                    }`}
                    onClick={() => applySpeed(s)}
                  >
                    {s === 1 ? "Normal" : `${s}x`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {hasSubtitles && (
            <button
              className={`${btn} text-xs font-bold ${subtitlesOn ? "bg-white/30" : ""}`}
              onClick={toggleSubtitles}
              title="Subtitles (c)"
            >
              CC
            </button>
          )}

          <button
            className={`${btn} hidden sm:flex ${isPip ? "bg-white/30" : ""}`}
            onClick={togglePip}
            title="Picture-in-Picture (p)"
          >
            <PictureInPicture2 className="w-5 h-5" />
          </button>

          <button
            className={`${btn} hidden md:flex ${theater ? "bg-white/30" : ""}`}
            onClick={() => onTheaterChange?.(!theater)}
            title="Theater mode (t)"
          >
            <RectangleHorizontal className="w-5 h-5" />
          </button>

          <button className={btn} onClick={toggleFullscreen} title="Full screen (f)">
            {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}