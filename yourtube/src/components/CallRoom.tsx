"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { Socket } from "socket.io-client";
import {
  Circle, Copy, Hand, Lock, MessageSquare, Mic, MicOff, MonitorUp, Paperclip,
  PhoneOff, RefreshCw, Send, Settings, Smile, Unlock, Users, Video, VideoOff, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import CallTile from "./CallTile";
import { createCallSocket } from "@/lib/callSocket";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

type Participant = {
  id: string; userId: string; name: string; image: string;
  micOn: boolean; camOn: boolean; handRaised: boolean; sharing: boolean;
  isHost: boolean; isCoHost: boolean; micLocked: boolean;
};
type ChatFile = { name: string; type: string; size: number; data: string | null };
type ChatMsg = {
  id: string; from: string; userId: string; name: string;
  text: string; file: ChatFile | null; at: number;
};
type RoomState = { locked: boolean; perms: { screenShare: boolean; chat: boolean }; startedAt: number };
type PeerEntry = { pc: RTCPeerConnection; initiator: boolean; pending: RTCIceCandidateInit[] };
type Phase = "loading" | "preview" | "in-call" | "ended" | "error";
type Quality = "good" | "fair" | "poor";

const TURN_URLS = (process.env.NEXT_PUBLIC_TURN_URL || "")
  .split(",")
  .map((u) => u.trim())
  .filter(Boolean);

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  ...(TURN_URLS.length
    ? [
        {
          urls: TURN_URLS,
          username: process.env.NEXT_PUBLIC_TURN_USERNAME,
          credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
        },
      ]
    : []),
];

const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const EMOJIS = ["😀", "😂", "👍", "👏", "🎉", "❤️", "🙏", "😮"];
const MAX_FILE = 2 * 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
};
const plain = (d: RTCSessionDescription | null) => ({ type: d!.type, sdp: d!.sdp });

export default function CallRoom({ roomId }: { roomId: string }) {
  const router = useRouter();
  const { user } = useUser();

  // ----- refs (used inside socket / WebRTC callbacks) -----
  const socketRef = useRef<Socket | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const remoteStreamsRef = useRef<Record<string, MediaStream>>({});
  const selfIdRef = useRef("");
    const wasLostRef = useRef(false);
  const joinedRef = useRef(false);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const facingRef = useRef<"user" | "environment">("user");
  const micOnRef = useRef(false);
  const camOnRef = useRef(false);
  const panelRef = useRef<"none" | "people" | "chat">("none");
  const signalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const retriesRef = useRef<Record<string, number>>({});
  const recorderRef = useRef<MediaRecorder | null>(null);
  const roomRef = useRef<RoomState>({ locked: false, perms: { screenShare: true, chat: true }, startedAt: Date.now() });
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ----- state -----
  const [phase, setPhase] = useState<Phase>("loading");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeKey, setNoticeKey] = useState(0);
  const [mediaIssue, setMediaIssue] = useState("");
  const [connLost, setConnLost] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [participants, setParticipants] = useState<Record<string, Participant>>({});
  const [selfId, setSelfId] = useState("");
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [handUp, setHandUp] = useState(false);
  const [room, setRoom] = useState<RoomState>({ locked: false, perms: { screenShare: true, chat: true }, startedAt: Date.now() });
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatText, setChatText] = useState("");
  const [panel, setPanel] = useState<"none" | "people" | "chat">("none");
  const [unread, setUnread] = useState(0);
  const [quality, setQuality] = useState<Record<string, Quality>>({});
  const [now, setNow] = useState(Date.now());
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [showDevices, setShowDevices] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [recording, setRecording] = useState(false);

  const me = participants[selfId];
  const canModerate = !!me && (me.isHost || me.isCoHost);

  // a toast that always re-appears, even when the same text is shown twice
  const notify = (text: string) => {
    setNotice(text);
    setNoticeKey((k) => k + 1);
  };

  // =====================  local media  =====================
  const syncLocal = () => {
    const tracks: MediaStreamTrack[] = [];
    if (audioTrackRef.current) tracks.push(audioTrackRef.current);
    const v = screenTrackRef.current || cameraTrackRef.current;
    if (v) tracks.push(v);
    setLocalStream(new MediaStream(tracks));
  };

  const replaceSenders = (kind: "audio" | "video", track: MediaStreamTrack | null) => {
    peersRef.current.forEach(({ pc }) => {
      const t = pc.getTransceivers().find((x) => x.receiver.track.kind === kind);
      t?.sender.replaceTrack(track).catch(() => {});
    });
  };

  const emitMedia = () => {
    if (!joinedRef.current) return;
    socketRef.current?.emit("media-state", { micOn: micOnRef.current, camOn: camOnRef.current });
  };

  const loadDevices = async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setMics(list.filter((d) => d.kind === "audioinput"));
      setCams(list.filter((d) => d.kind === "videoinput"));
    } catch { /* ignore */ }
  };

  const toggleMic = () => {
    const t = audioTrackRef.current;
    if (!t) { notify("No microphone available. Allow access in your browser and refresh."); return; }

    if (!micOnRef.current && me?.micLocked) {
      notify("The host has turned off your microphone. Only the host can allow you to unmute.");
      return;
    }
    t.enabled = !t.enabled;
    micOnRef.current = t.enabled;
    setMicOn(t.enabled);
    emitMedia();
  };

  const swapCameraTrack = (track: MediaStreamTrack) => {
    cameraTrackRef.current?.stop();
    track.enabled = camOnRef.current;
    cameraTrackRef.current = track;
    if (!screenTrackRef.current) replaceSenders("video", track);
    syncLocal();
  };

  const toggleCam = async () => {
    const t = cameraTrackRef.current;
    if (!t) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        camOnRef.current = true;
        swapCameraTrack(s.getVideoTracks()[0]);
        setCamOn(true);
        setMediaIssue("");
        emitMedia();
      } catch {
        notify("Camera permission denied. Allow it in your browser's address bar.");
      }
      return;
    }
    t.enabled = !t.enabled;
    camOnRef.current = t.enabled;
    setCamOn(t.enabled);
    emitMedia();
  };

  const flipCamera = async () => {
    const next = facingRef.current === "user" ? "environment" : "user";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next } } });
      facingRef.current = next;
      swapCameraTrack(s.getVideoTracks()[0]);
    } catch {
      notify("Could not switch the camera.");
    }
  };

  const switchDevice = async (kind: "audio" | "video", deviceId: string) => {
    try {
      const s = await navigator.mediaDevices.getUserMedia(
        kind === "audio"
          ? { audio: { ...AUDIO, deviceId: { exact: deviceId } } }
          : { video: { deviceId: { exact: deviceId } } }
      );
      if (kind === "audio") {
        const track = s.getAudioTracks()[0];
        audioTrackRef.current?.stop();
        track.enabled = micOnRef.current;
        audioTrackRef.current = track;
        replaceSenders("audio", track);
        syncLocal();
      } else {
        swapCameraTrack(s.getVideoTracks()[0]);
      }
    } catch {
      notify("Could not switch to that device.");
    }
  };

  const stopShare = () => {
    if (!screenTrackRef.current) return;
    screenTrackRef.current.stop();
    screenTrackRef.current = null;
    replaceSenders("video", cameraTrackRef.current);
    socketRef.current?.emit("screen-share", { sharing: false });
    setSharing(false);
    syncLocal();
  };

  const startShare = async () => {
    const socket = socketRef.current;
    if (!socket || !navigator.mediaDevices?.getDisplayMedia) {
      notify("Screen sharing is not supported in this browser.");
      return;
    }
    const res: any = await new Promise((resolve) =>
      socket.emit("screen-share", { sharing: true }, resolve)
    );
    if (res?.error) { notify(res.error); return; }

    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = ds.getVideoTracks()[0];
      track.onended = stopShare; // the browser's own "Stop sharing" button
      screenTrackRef.current = track;
      replaceSenders("video", track);
      setSharing(true);
      syncLocal();
    } catch {
      socket.emit("screen-share", { sharing: false });
    }
  };

  const toggleHand = () => {
    const next = !handUp;
    setHandUp(next);
    socketRef.current?.emit("raise-hand", { raised: next });
  };

  // =====================  peer connections  =====================
  const closePeer = (peerId: string, dropStream: boolean) => {
    const entry = peersRef.current.get(peerId);
    if (entry) {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.close();
      peersRef.current.delete(peerId);
    }
    if (dropStream) {
      delete remoteStreamsRef.current[peerId];
      delete retriesRef.current[peerId];
      setRemoteStreams((s) => { const n = { ...s }; delete n[peerId]; return n; });
      setQuality((q) => { const n = { ...q }; delete n[peerId]; return n; });
    }
  };

  // put our current microphone and camera/screen onto a connection's audio and video slots
  const attachLocalTracks = async (pc: RTCPeerConnection) => {
    const jobs = pc.getTransceivers().map((t) => {
      const kind = t.receiver.track.kind;
      const track =
        kind === "audio"
          ? audioTrackRef.current
          : screenTrackRef.current || cameraTrackRef.current;
      try { t.direction = "sendrecv"; } catch { /* ignore */ }
      return t.sender.replaceTrack(track).catch(() => {});
    });
    await Promise.all(jobs);
  };

  const handlePeerFailure = (peerId: string) => {
    const entry = peersRef.current.get(peerId);
    if (!entry) return;
    const tries = (retriesRef.current[peerId] = (retriesRef.current[peerId] || 0) + 1);
    const wasInitiator = entry.initiator;
    closePeer(peerId, false);

    if (tries > 3) { notify("Lost the connection to a participant."); return; }

    setTimeout(() => {
      if (!joinedRef.current || retriesRef.current[peerId] === undefined) return;
      if (wasInitiator) createPeer(peerId, true);
      else socketRef.current?.emit("signal", { to: peerId, data: { type: "request-offer" } });
    }, 1500);
  };

  const createPeer = (peerId: string, initiator: boolean): PeerEntry => {
    closePeer(peerId, false);
    delete remoteStreamsRef.current[peerId];

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const entry: PeerEntry = { pc, initiator, pending: [] };
    peersRef.current.set(peerId, entry);

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socketRef.current?.emit("signal", { to: peerId, data: { candidate: e.candidate.toJSON() } });
      }
    };

    pc.ontrack = (e) => {
      const old = remoteStreamsRef.current[peerId];
      const kept = old ? old.getTracks().filter((t) => t.id !== e.track.id) : [];
      const stream = new MediaStream([...kept, e.track]);
      remoteStreamsRef.current[peerId] = stream;
      setRemoteStreams((s) => ({ ...s, [peerId]: stream }));
    };

    pc.onconnectionstatechange = () => {
      console.log(`[call] peer ${peerId.slice(0, 5)} -> ${pc.connectionState}`);
      if (pc.connectionState === "connected") retriesRef.current[peerId] = 0;
      if (pc.connectionState === "failed") handlePeerFailure(peerId);
      if (pc.connectionState === "disconnected") {
        setTimeout(() => {
          if (peersRef.current.get(peerId)?.pc === pc && pc.connectionState === "disconnected") {
            handlePeerFailure(peerId);
          }
        }, 6000);
      }
    };

    if (initiator) {
      (async () => {
        try {
          pc.addTransceiver("audio", { direction: "sendrecv" });
          pc.addTransceiver("video", { direction: "sendrecv" });
          await attachLocalTracks(pc);
          await pc.setLocalDescription();
          socketRef.current?.emit("signal", { to: peerId, data: { sdp: plain(pc.localDescription) } });
        } catch (e) { console.error("Offer failed:", e); }
      })();
    }
    return entry;
  };

  const flushPending = async (entry: PeerEntry) => {
    for (const c of entry.pending.splice(0)) {
      try { await entry.pc.addIceCandidate(c); } catch { /* ignore stale candidates */ }
    }
  };

  const processSignal = async (from: string, data: any) => {
    if (data?.type === "request-offer") { createPeer(from, true); return; }

    if (data?.sdp?.type === "offer") {
      const cur = peersRef.current.get(from);
      // both sides offered at once: the lower socket id keeps its own offer
      if (cur && cur.pc.signalingState === "have-local-offer" && selfIdRef.current < from) return;

      const entry = createPeer(from, false);
      await entry.pc.setRemoteDescription(data.sdp);
      await flushPending(entry);
      await attachLocalTracks(entry.pc); // our tracks go on the slots the offer created
      await entry.pc.setLocalDescription();
      socketRef.current?.emit("signal", { to: from, data: { sdp: plain(entry.pc.localDescription) } });
    } else if (data?.sdp?.type === "answer") {
      const entry = peersRef.current.get(from);
      if (entry && entry.pc.signalingState === "have-local-offer") {
        await entry.pc.setRemoteDescription(data.sdp);
        await flushPending(entry);
      }
    } else if (data?.candidate) {
      const entry = peersRef.current.get(from);
      if (!entry) return;
      if (entry.pc.remoteDescription) {
        try { await entry.pc.addIceCandidate(data.candidate); } catch { /* ignore */ }
      } else {
        entry.pending.push(data.candidate);
      }
    }
  };

  // =====================  join / leave  =====================
  const joinRoom = () => {
    const socket = socketRef.current;
    if (!socket) return;

    socket.emit(
      "join-room",
      { roomId, micOn: micOnRef.current, camOn: camOnRef.current },
      (res: any) => {
        if (res?.error) {
          joinedRef.current = false;
          sessionStorage.removeItem(`call-${roomId}`);
          setMessage(res.error);
          setPhase("error");
          return;
        }
        selfIdRef.current = res.selfId;
        joinedRef.current = true;
        sessionStorage.setItem(`call-${roomId}`, "1"); // a refresh rejoins automatically

        // a (re)join starts from clean connections: socket ids change after a reconnect
        peersRef.current.forEach((_, id) => closePeer(id, true));
        remoteStreamsRef.current = {};
        setRemoteStreams({});

        const map: Record<string, Participant> = {};
        res.participants.forEach((p: Participant) => (map[p.id] = p));
        setSelfId(res.selfId);
        setParticipants(map);
        setMessages(res.messages || []);
        setRoom(res.state);
        roomRef.current = res.state;

        // the host may have locked this microphone before we (re)joined
        if (map[res.selfId]?.micLocked && audioTrackRef.current) {
          audioTrackRef.current.enabled = false;
          micOnRef.current = false;
          setMicOn(false);
        }
        setPhase("in-call");

        res.participants
          .filter((p: Participant) => p.id !== res.selfId)
          .forEach((p: Participant) => createPeer(p.id, true));
      }
    );
  };

  const teardown = () => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    peersRef.current.forEach((_, id) => closePeer(id, true));
    [audioTrackRef, cameraTrackRef, screenTrackRef].forEach((r) => { r.current?.stop(); r.current = null; });
    const s = socketRef.current;
    if (s) { s.removeAllListeners(); s.disconnect(); socketRef.current = null; }
    joinedRef.current = false;
  };

  const finishCall = (text: string) => {
    sessionStorage.removeItem(`call-${roomId}`);
    teardown();
    setMessage(text);
    setPhase("ended");
  };

  const leaveCall = () => {
    socketRef.current?.emit("leave-room");
    finishCall("You left the meeting.");
  };

  const hostAction = (action: string, extra: Record<string, any> = {}) => {
    socketRef.current?.emit("host-action", { action, ...extra }, (res: any) => {
      if (res?.error) notify(res.error);
    });
  };

  // =====================  chat  =====================
  const openPanel = (p: "none" | "people" | "chat") => {
    const next = panelRef.current === p ? "none" : p;
    panelRef.current = next;
    setPanel(next);
    if (next === "chat") setUnread(0);
  };

  const chatBlocked = !room.perms.chat && !canModerate;

  const sendChat = (text: string, file?: { name: string; type: string; data: string }) => {
    if (chatBlocked) { notify("The host has turned off chat."); return; }
    socketRef.current?.emit("chat-message", { text, file }, (res: any) => {
      if (res?.error) notify(res.error);
    });
  };

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (chatBlocked) { notify("The host has turned off chat."); return; }
    if (f.size > MAX_FILE) { notify("File too large (max 2 MB)."); return; }
    const reader = new FileReader();
    reader.onload = () => sendChat("", { name: f.name, type: f.type, data: String(reader.result) });
    reader.readAsDataURL(f);
  };

  // =====================  recording (host only, saved on this computer)  =====================
  const toggleRecording = async () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(display);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        display.getTracks().forEach((t) => t.stop());
        const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `meeting-${roomId}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        setRecording(false);
      };
      display.getVideoTracks()[0].onended = () => rec.state !== "inactive" && rec.stop();
      rec.start(1000);
      recorderRef.current = rec;
      setRecording(true);
      notify("Recording. Choose this browser tab in the share prompt. The file saves on your computer when you stop.");
    } catch {
      notify("Recording was cancelled.");
    }
  };

  // =====================  start-up  =====================
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const init = async () => {
      try {
        const info = await axiosInstance.get(`/call/${roomId}`);
        if (info.data.ended) { setMessage("This meeting has ended."); setPhase("error"); return; }
      } catch (e: any) {
        setMessage(e?.response?.status === 404 ? "Meeting not found. Check the link or code." : "Could not load the meeting.");
        setPhase("error");
        return;
      }

      // ask for camera + mic, falling back to audio-only or video-only when something is blocked
      let audio: MediaStreamTrack | null = null;
      let video: MediaStreamTrack | null = null;
      let note = "";

      if (!navigator.mediaDevices?.getUserMedia) {
        note = "Camera and microphone need a secure (https) page.";
      } else {
        const attempts: MediaStreamConstraints[] = [
          { audio: AUDIO, video: { width: { ideal: 1280 }, height: { ideal: 720 } } },
          { audio: AUDIO },
          { video: true },
        ];
        for (let i = 0; i < attempts.length; i++) {
          try {
            const s = await navigator.mediaDevices.getUserMedia(attempts[i]);
            audio = s.getAudioTracks()[0] || null;
            video = s.getVideoTracks()[0] || null;
            if (i === 1) note = "Camera is blocked or unavailable. You are joining with audio only.";
            if (i === 2) note = "Microphone is blocked or unavailable. Others will not hear you.";
            break;
          } catch { /* try the next option */ }
        }
        if (!audio && !video && !note) {
          note = "Microphone and camera are blocked. You can still watch, listen and chat. Allow access in the address bar and refresh to use them.";
        }
      }

      if (cancelled) { audio?.stop(); video?.stop(); return; }

      audioTrackRef.current = audio;
      cameraTrackRef.current = video;
      micOnRef.current = !!audio;
      camOnRef.current = !!video;
      setMicOn(!!audio);
      setCamOn(!!video);
      setMediaIssue(note);
      syncLocal();
      loadDevices();
      navigator.mediaDevices?.addEventListener?.("devicechange", loadDevices);

      const socket = createCallSocket();
      socketRef.current = socket;

            socket.on("connect", () => {
        if (joinedRef.current) joinRoom(); // the 1-second check above clears the bar and shows "Reconnected."
      });
      socket.on("disconnect", (reason) => {
        if (joinedRef.current && reason !== "io client disconnect") setConnLost(true);
      });
      socket.on("connect_error", () => {
        if (joinedRef.current) setConnLost(true);
        // when the server refuses a reconnect, Socket.IO stops retrying: retry by hand
        if (!socket.active) {
          if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
          retryTimerRef.current = setTimeout(() => {
            if (socketRef.current && !socketRef.current.connected) socketRef.current.connect();
          }, 3000);
        }
      });

      socket.on("participant-joined", (p: Participant) => {
        setParticipants((s) => ({ ...s, [p.id]: p }));
        notify(`${p.name} joined`);
      });
      socket.on("participant-left", ({ id }: { id: string }) => {
        closePeer(id, true);
        setParticipants((s) => {
          const n = { ...s };
          if (n[id]) notify(`${n[id].name} left`);
          delete n[id];
          return n;
        });
      });
      socket.on("participant-updated", (p: Participant) => setParticipants((s) => ({ ...s, [p.id]: p })));

      socket.on("room-state", (state: RoomState) => {
        const prev = roomRef.current;
        if (prev.perms.chat !== state.perms.chat)
          notify(state.perms.chat ? "Chat was turned on." : "The host has turned off chat.");
        else if (prev.perms.screenShare !== state.perms.screenShare)
          notify(state.perms.screenShare ? "Screen sharing was turned on." : "The host has turned off screen sharing.");
        else if (prev.locked !== state.locked)
          notify(state.locked ? "The meeting was locked." : "The meeting was unlocked.");
        roomRef.current = state;
        setRoom(state);
      });

      socket.on("signal", ({ from, data }) => {
        signalQueueRef.current = signalQueueRef.current
          .then(() => processSignal(from, data))
          .catch((e) => console.error("Signal error:", e));
      });
      socket.on("chat-message", (msg: ChatMsg) => {
        setMessages((m) => [...m, msg]);
        if (panelRef.current !== "chat" && msg.from !== selfIdRef.current) setUnread((u) => u + 1);
      });

      socket.on("force-mute", () => {
        if (audioTrackRef.current) audioTrackRef.current.enabled = false;
        micOnRef.current = false;
        setMicOn(false);
        notify("The host has turned off your microphone. Only the host can allow you to unmute.");
      });
      socket.on("mic-allowed", () => notify("The host allowed you to unmute. Click the microphone to speak."));
      socket.on("force-stop-share", () => { stopShare(); notify("The host turned off screen sharing."); });
      socket.on("removed", () => finishCall("You were removed from the meeting by the host."));
      socket.on("meeting-ended", () => finishCall("The host ended the meeting."));
      socket.on("replaced", () => finishCall("You joined this meeting from another tab or device, so this session ended."));

      socket.connect();

      if (sessionStorage.getItem(`call-${roomId}`)) joinRoom(); // refresh -> rejoin
      else setPhase("preview");
    };

    init();
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", loadDevices);
      teardown();
    };
  }, [user?._id, roomId]);

  // browser online / offline signals
  // keep the "connection lost" bar in sync with the real connection state
  useEffect(() => {
    const check = () => {
      if (!joinedRef.current) return;

      const healthy = navigator.onLine && !!socketRef.current?.connected;
      setConnLost(!healthy);

      if (healthy && wasLostRef.current) notify("Reconnected.");
      wasLostRef.current = !healthy;
    };

    const goOnline = () => {
      const s = socketRef.current;
      if (s && !s.connected) s.connect(); // nudge the socket as soon as Wi-Fi returns
      check();
    };

    window.addEventListener("offline", check);
    window.addEventListener("online", goOnline);
    const timer = setInterval(check, 1000);

    return () => {
      window.removeEventListener("offline", check);
      window.removeEventListener("online", goOnline);
      clearInterval(timer);
    };
  }, []);

  // call timer
  useEffect(() => {
    if (phase !== "in-call") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // toasts fade after a few seconds
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [noticeKey]);

  // connection quality + low-bandwidth adaptation
  useEffect(() => {
    if (phase !== "in-call") return;
    const timer = setInterval(async () => {
      const next: Record<string, Quality> = {};

      for (const [id, { pc }] of Array.from(peersRef.current.entries())) {
        if (pc.connectionState !== "connected") continue;
        try {
          const stats = await pc.getStats();
          let rtt: number | null = null;
          let lost = 0, received = 0;
          stats.forEach((r: any) => {
            if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded" && typeof r.currentRoundTripTime === "number") rtt = r.currentRoundTripTime;
            if (r.type === "inbound-rtp" && r.kind === "video") { lost += r.packetsLost || 0; received += r.packetsReceived || 0; }
          });
          const loss = received + lost > 0 ? lost / (received + lost) : 0;
          const level: Quality =
            (rtt !== null && rtt > 0.4) || loss > 0.08 ? "poor"
            : (rtt !== null && rtt > 0.15) || loss > 0.03 ? "fair"
            : "good";
          next[id] = level;

          const sender = pc.getTransceivers().find((t) => t.receiver.track.kind === "video")?.sender;
          if (sender && sender.track) {
            const params: any = sender.getParameters();
            if (!params.encodings || !params.encodings.length) params.encodings = [{}];
            const e = params.encodings[0];
            const want =
              level === "poor" ? { maxBitrate: 250_000, scaleResolutionDownBy: 2 }
              : level === "fair" ? { maxBitrate: 700_000, scaleResolutionDownBy: 1.5 }
              : { maxBitrate: undefined, scaleResolutionDownBy: 1 };
            if (e.maxBitrate !== want.maxBitrate || e.scaleResolutionDownBy !== want.scaleResolutionDownBy) {
              e.maxBitrate = want.maxBitrate;
              e.scaleResolutionDownBy = want.scaleResolutionDownBy;
              await sender.setParameters(params).catch(() => {});
            }
          }
        } catch { /* ignore a failed stats read */ }
      }
      setQuality(next);
    }, 4000);
    return () => clearInterval(timer);
  }, [phase]);

  // =====================  screens  =====================
  if (!user) return <main className="flex-1 p-6">Please sign in to join the call.</main>;

  if (phase === "loading") {
    return <main className="flex-1 p-6">Preparing your meeting...</main>;
  }

  if (phase === "error" || phase === "ended") {
    return (
      <main className="flex-1 p-6">
        <div className="max-w-md space-y-4">
          <h1 className="text-xl font-semibold">{phase === "ended" ? "Meeting finished" : "Cannot join"}</h1>
          <p>{message}</p>
          <Button onClick={() => router.push("/call")}>Back to video calls</Button>
        </div>
      </main>
    );
  }

  const toast = notice ? (
    <div className="absolute left-1/2 top-3 z-40 -translate-x-1/2 rounded bg-black/90 px-3 py-1.5 text-sm text-white shadow-lg">
      {notice}
    </div>
  ) : null;

  const issueBanner = mediaIssue ? (
    <div className="rounded bg-yellow-500 px-3 py-1.5 text-sm text-black">{mediaIssue}</div>
  ) : null;

  if (phase === "preview") {
    return (
      <main className="relative flex flex-1 items-center justify-center bg-neutral-900 p-6 text-white">
        {toast}
        <div className="w-full max-w-lg space-y-4">
          <h1 className="text-xl font-semibold">Ready to join?</h1>
          {issueBanner}
          <CallTile
            stream={localStream}
            name={user?.channelname || user?.name || "You"}
            micOn={micOn}
            camOn={camOn}
            isLocal
          />
          <div className="flex justify-center gap-3">
            <Button variant="secondary" onClick={toggleMic}>
              {micOn ? <Mic className="mr-2 h-4 w-4" /> : <MicOff className="mr-2 h-4 w-4" />}
              {micOn ? "Mic on" : "Mic off"}
            </Button>
            <Button variant="secondary" onClick={toggleCam}>
              {camOn ? <Video className="mr-2 h-4 w-4" /> : <VideoOff className="mr-2 h-4 w-4" />}
              {camOn ? "Camera on" : "Camera off"}
            </Button>
          </div>
          <div className="flex justify-between">
            <Button variant="ghost" className="text-white" onClick={() => { teardown(); router.push("/call"); }}>
              Cancel
            </Button>
            <Button onClick={joinRoom}>Join now</Button>
          </div>
          <p className="text-center text-xs opacity-70">Meeting code: {roomId}</p>
        </div>
      </main>
    );
  }

  // ----- in the call -----
  const remoteList = Object.values(participants).filter((p) => p.id !== selfId);
  const tileCount = remoteList.length + 1;
   const gridClass =
    tileCount <= 1
      ? "grid-cols-1"
      : tileCount <= 4
      ? "grid-cols-1 sm:grid-cols-2"
      : "grid-cols-2 lg:grid-cols-3";
  const roleOf = (p: Participant) => (p.isHost ? "Host" : p.isCoHost ? "Co-host" : "");
  const btn = "rounded-full p-3 text-white hover:bg-white/20 transition-colors";
  const shareBlocked = !room.perms.screenShare && !canModerate;

  return (
    <main className="relative flex h-[calc(100dvh-57px)]flex-1 flex-col bg-neutral-900 text-white">
      {toast}

      {connLost && (
        <div className="absolute inset-x-0 top-0 z-50 bg-yellow-500 py-1 text-center text-sm text-black">
          Connection lost. Trying to reconnect...
        </div>
      )}

      {/* top bar */}
      <div className="flex items-center gap-3 px-4 py-2 text-sm">
        <span className="font-medium">{roomId}</span>
        <button
          className="flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20"
          onClick={() => { navigator.clipboard?.writeText(`${window.location.origin}/call/${roomId}`); notify("Meeting link copied"); }}
        >
          <Copy className="h-3 w-3" /> Copy link
        </button>
        {room.locked && <span className="flex items-center gap-1 text-yellow-400"><Lock className="h-3 w-3" /> Locked</span>}
        {me?.micLocked && <span className="text-yellow-400">Muted by host</span>}
        {recording && <span className="flex items-center gap-1 text-red-400"><Circle className="h-3 w-3 fill-red-500" /> Recording</span>}
        <span className="flex-1" />
        <span className="tabular-nums">{fmtDuration(now - room.startedAt)}</span>
        <span className="flex items-center gap-1"><Users className="h-4 w-4" /> {tileCount}</span>
      </div>

      {mediaIssue && <div className="px-4 pb-2">{issueBanner}</div>}

      <div className="flex min-h-0 flex-1">
        {/* video grid */}
    <div className={`grid flex-1 content-center gap-2 overflow-auto p-2 ${gridClass}`}> 
          <CallTile
            stream={localStream}
            name={me?.name || user?.name || "You"}
            micOn={micOn}
            camOn={camOn}
            handRaised={handUp}
            sharing={sharing}
            role={me ? roleOf(me) : ""}
            isLocal
          />
          {remoteList.map((p) => (
            <CallTile
              key={p.id}
              stream={remoteStreams[p.id] || null}
              name={p.name}
              micOn={p.micOn}
              camOn={p.camOn}
              handRaised={p.handRaised}
              sharing={p.sharing}
              quality={quality[p.id] || null}
              role={roleOf(p)}
            />
          ))}
        </div>

        {/* side panel */}
               {panel !== "none" && (
          <>
            <div
              className="fixed inset-0 z-20 bg-black/50 md:hidden"
              onClick={() => openPanel(panel)}
            />
            <aside className="fixed inset-y-0 right-0 z-30 flex w-[88%] max-w-sm flex-col border-l border-white/10 bg-neutral-800 md:static md:z-auto md:w-80 md:max-w-none md:shrink-0">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 md:hidden">
                <span className="text-sm font-semibold">
                  {panel === "people" ? "Participants" : "Chat"}
                </span>
                <button
                  className="rounded-full p-1.5 hover:bg-white/20"
                  onClick={() => openPanel(panel)}
                  aria-label="Close panel"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            {panel === "people" ? (
              <div className="flex-1 space-y-3 overflow-auto p-3 text-sm">
                <h2 className="font-semibold">Participants ({tileCount})</h2>

                {canModerate && (
                  <div className="space-y-2 rounded border border-white/10 p-2">
                    <button className="flex items-center gap-2" onClick={() => hostAction(room.locked ? "unlock" : "lock")}>
                      {room.locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                      {room.locked ? "Unlock meeting" : "Lock meeting"}
                    </button>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={room.perms.screenShare}
                        onChange={(e) => hostAction("set-permission", { key: "screenShare", value: e.target.checked })} />
                      Allow screen sharing
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={room.perms.chat}
                        onChange={(e) => hostAction("set-permission", { key: "chat", value: e.target.checked })} />
                      Allow chat
                    </label>
                  </div>
                )}

                {Object.values(participants).map((p) => (
                  <div key={p.id} className="rounded border border-white/10 p-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 truncate">
                        {p.name}{p.id === selfId ? " (You)" : ""}{" "}
                        {roleOf(p) && <em className="text-xs opacity-70">· {roleOf(p)}</em>}
                        {p.micLocked && <em className="text-xs text-yellow-400"> · muted by host</em>}
                      </span>
                      {p.handRaised && <Hand className="h-4 w-4 text-yellow-400" />}
                      {p.micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4 text-red-400" />}
                      {p.camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4 text-red-400" />}
                    </div>
                    {canModerate && p.id !== selfId && !p.isHost && (
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <button
                          className="rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                          onClick={() => hostAction(p.micLocked ? "allow-unmute" : "mute", { target: p.id })}
                        >
                          {p.micLocked ? "Allow unmute" : "Mute"}
                        </button>
                        <button className="rounded bg-red-600/80 px-2 py-1 hover:bg-red-600" onClick={() => hostAction("remove", { target: p.id })}>Remove</button>
                        {me?.isHost && (
                          <button className="rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                            onClick={() => hostAction(p.isCoHost ? "remove-cohost" : "make-cohost", { target: p.id })}>
                            {p.isCoHost ? "Remove co-host" : "Make co-host"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <h2 className="p-3 font-semibold">In-call chat</h2>
                <div className="flex-1 space-y-3 overflow-auto px-3 text-sm">
                  {messages.length === 0 && <p className="opacity-60">No messages yet.</p>}
                  {messages.map((m) => (
                    <div key={m.id}>
                      <p className="text-xs opacity-60">{m.from === selfId ? "You" : m.name} · {new Date(m.at).toLocaleTimeString()}</p>
                      {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                      {m.file && (
                        <div className="mt-1 rounded bg-white/10 p-2 text-xs">
                          {m.file.data && m.file.type.startsWith("image/") && (
                            <img src={m.file.data} alt={m.file.name} className="mb-1 max-h-40 rounded" />
                          )}
                          {m.file.data ? (
                            <a href={m.file.data} download={m.file.name} className="underline">📎 {m.file.name}</a>
                          ) : (
                            <span>📎 {m.file.name} (shared earlier)</span>
                          )}
                          <span className="opacity-60"> · {(m.file.size / 1024).toFixed(0)} KB</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {chatBlocked && (
                  <p className="mx-3 mb-1 rounded bg-yellow-500/20 px-2 py-1 text-xs text-yellow-300">
                    The host has turned off chat.
                  </p>
                )}

                {showEmoji && (
                  <div className="flex gap-2 px-3 pt-2 text-xl">
                    {EMOJIS.map((e) => (
                      <button key={e} onClick={() => (chatBlocked ? notify("The host has turned off chat.") : setChatText((t) => t + e))}>{e}</button>
                    ))}
                  </div>
                )}
                <form
                  className="flex items-center gap-1 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (chatBlocked) { notify("The host has turned off chat."); return; }
                    if (!chatText.trim()) return;
                    sendChat(chatText.trim());
                    setChatText("");
                  }}
                >
                  <button type="button" className="p-1" onClick={() => setShowEmoji((s) => !s)} title="Emoji"><Smile className="h-5 w-5" /></button>
                  <label
                    className="cursor-pointer p-1"
                    title="Send a file (max 2 MB)"
                    onClick={(e) => { if (chatBlocked) { e.preventDefault(); notify("The host has turned off chat."); } }}
                  >
                    <Paperclip className="h-5 w-5" />
                    <input type="file" className="hidden" onChange={onPickFile} />
                  </label>
                  <Input
                    value={chatText}
                    readOnly={chatBlocked}
                    onFocus={() => chatBlocked && notify("The host has turned off chat.")}
                    onChange={(e) => !chatBlocked && setChatText(e.target.value)}
                    placeholder={chatBlocked ? "Chat is turned off by the host" : "Message"}
                    maxLength={1000}
                    className="bg-neutral-700 text-white"
                  />
                  <button type="submit" className="p-1"><Send className="h-5 w-5" /></button>
                </form>
              </div>
            )}
                      </aside>
          </>
        )}
      </div>

      {/* device menu */}
      {showDevices && (
        <div className="absolute bottom-20 left-1/2 z-30 w-72 -translate-x-1/2 space-y-2 rounded-lg bg-neutral-800 p-3 text-sm shadow-lg">
          <label className="block">Microphone
            <select className="mt-1 w-full rounded bg-neutral-700 p-1" onChange={(e) => switchDevice("audio", e.target.value)}>
              {mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
            </select>
          </label>
          <label className="block">Camera
            <select className="mt-1 w-full rounded bg-neutral-700 p-1" onChange={(e) => switchDevice("video", e.target.value)}>
              {cams.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
            </select>
          </label>
        </div>
      )}

      {/* toolbar */}
      <div className="flex flex-wrap items-center justify-center gap-1 px-2 py-3">
        <button className={`${btn} ${micOn ? "" : "bg-red-600"}`} onClick={toggleMic} title="Mute / unmute">
          {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
        </button>
        <button className={`${btn} ${camOn ? "" : "bg-red-600"}`} onClick={toggleCam} title="Camera on / off">
          {camOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
        </button>
        {cams.length > 1 && (
          <button className={btn} onClick={flipCamera} title="Switch front / rear camera"><RefreshCw className="h-5 w-5" /></button>
        )}
        <button
          className={`${btn} ${sharing ? "bg-blue-600" : ""} ${shareBlocked ? "opacity-50" : ""}`}
          onClick={() => {
            if (sharing) { stopShare(); return; }
            if (shareBlocked) { notify("The host has turned off screen sharing."); return; }
            startShare();
          }}
          title="Share screen"
        >
          <MonitorUp className="h-5 w-5" />
        </button>
        <button className={`${btn} ${handUp ? "bg-yellow-500 text-black" : ""}`} onClick={toggleHand} title="Raise hand">
          <Hand className="h-5 w-5" />
        </button>
        <button className={btn} onClick={() => setShowDevices((s) => !s)} title="Choose microphone / camera"><Settings className="h-5 w-5" /></button>
        {me?.isHost && (
          <button className={`${btn} ${recording ? "bg-red-600" : ""}`} onClick={toggleRecording} title="Record (host only)">
            <Circle className="h-5 w-5" />
          </button>
        )}
        <button className={`${btn} ${panel === "people" ? "bg-white/20" : ""}`} onClick={() => openPanel("people")} title="Participants">
          <Users className="h-5 w-5" />
        </button>
        <button className={`relative ${btn} ${panel === "chat" ? "bg-white/20" : ""}`} onClick={() => openPanel("chat")} title="Chat">
          <MessageSquare className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute right-0 top-0 rounded-full bg-red-600 px-1.5 text-[10px]">{unread}</span>
          )}
        </button>
        <button className="rounded-full bg-red-600 p-3 hover:bg-red-700" onClick={leaveCall} title="Leave">
          <PhoneOff className="h-5 w-5" />
        </button>
        {me?.isHost && (
          <Button variant="destructive" size="sm" onClick={() => hostAction("end")}>End for all</Button>
        )}
      </div>
    </main>
  );
}