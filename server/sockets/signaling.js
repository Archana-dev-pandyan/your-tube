import crypto from "crypto";
import { Server } from "socket.io";
import { adminAuth } from "../config/firebaseAdmin.js";
import users from "../Modals/Auth.js";
import meeting from "../Modals/meeting.js";

const MAX_TEXT = 1000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const EMPTY_ROOM_GRACE_MS = 60 * 1000;

const rooms = new Map();

const getRoom = (roomId) => {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      roomId,
      hostUserId: null,
      locked: false,
      perms: { screenShare: true, chat: true },
      participants: new Map(), // socketId -> participant
      coHosts: new Set(), // userIds
      known: new Set(), // userIds who have been in (may rejoin a locked room)
      banned: new Set(), // userIds removed by a host
      micLocked: new Set(), // userIds the host muted (cannot unmute themselves)
      messages: [],
      startedAt: Date.now(),
      cleanup: null,
    });
  }
  return rooms.get(roomId);
};

const publicParticipant = (room, id, p) => ({
  id,
  userId: p.userId,
  name: p.name,
  image: p.image,
  micOn: p.micOn,
  camOn: p.camOn,
  handRaised: p.handRaised,
  sharing: p.sharing,
  isHost: p.userId === room.hostUserId,
  isCoHost: room.coHosts.has(p.userId),
  micLocked: room.micLocked.has(p.userId),
});

const roomState = (room) => ({
  locked: room.locked,
  perms: room.perms,
  startedAt: room.startedAt,
});

const canModerate = (room, p) =>
  p.userId === room.hostUserId || room.coHosts.has(p.userId);

export const initSignaling = (httpServer) => {
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 4 * 1024 * 1024,
    pingInterval: 10000, // dead connections are noticed in ~18 s
    pingTimeout: 8000,
  });

  const removeParticipant = (room, socketId) => {
    if (!room.participants.delete(socketId)) return;
    io.to(room.roomId).emit("participant-left", { id: socketId });

    if (room.participants.size === 0) {
      room.cleanup = setTimeout(() => {
        if (room.participants.size === 0) rooms.delete(room.roomId);
      }, EMPTY_ROOM_GRACE_MS);
    }
  };

  // Only signed-in users with a valid Firebase token can connect
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required"));

      const decoded = await adminAuth.verifyIdToken(token);
      const user = await users.findOne({ email: decoded.email });
      if (!user) return next(new Error("User not found"));

      socket.data.user = {
        userId: String(user._id),
        name: user.channelname || user.name || "User",
        image: user.image || "",
      };
      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const me = socket.data.user;
    let currentRoom = null;

    const ctx = () => {
      const room = rooms.get(currentRoom);
      const p = room?.participants.get(socket.id);
      return room && p ? { room, p } : null;
    };

    const leave = () => {
      const c = ctx();
      if (c) removeParticipant(c.room, socket.id);
      if (currentRoom) socket.leave(currentRoom);
      currentRoom = null;
    };

    // ---------- join ----------
    socket.on("join-room", async ({ roomId, micOn = true, camOn = true } = {}, ack = () => {}) => {
      try {
        const meet = await meeting.findOne({ roomId: String(roomId || "") });
        if (!meet || meet.endedAt) {
          return ack({ error: "This meeting does not exist or has ended." });
        }

        const room = getRoom(meet.roomId);
        room.hostUserId = meet.hostid;

        if (room.banned.has(me.userId)) {
          return ack({ error: "You were removed from this meeting." });
        }

        // Same user joining again (refresh, reconnect, second device): replace the old session
        for (const [id, p] of room.participants) {
          if (p.userId === me.userId && id !== socket.id) {
            io.to(id).emit("replaced");
            const old = io.sockets.sockets.get(id);
            removeParticipant(room, id);
            old?.leave(room.roomId);
          }
        }

        if (room.cleanup) {
          clearTimeout(room.cleanup);
          room.cleanup = null;
        }

        const isHost = me.userId === room.hostUserId;
        const returning = room.known.has(me.userId);

        if (room.locked && !isHost && !returning && !room.coHosts.has(me.userId)) {
          return ack({ error: "This meeting is locked by the host." });
        }

        if (!room.participants.has(socket.id) && room.participants.size >= meet.maxParticipants) {
          return ack({ error: "This meeting is full." });
        }

        room.known.add(me.userId);
        room.participants.set(socket.id, {
          userId: me.userId,
          name: me.name,
          image: me.image,
          micOn: room.micLocked.has(me.userId) ? false : !!micOn,
          camOn: !!camOn,
          handRaised: false,
          sharing: false,
        });

        socket.join(room.roomId);
        currentRoom = room.roomId;

        if (!meet.startedAt) {
          meet.startedAt = new Date();
          await meet.save();
        }

        const self = publicParticipant(room, socket.id, room.participants.get(socket.id));
        socket.to(room.roomId).emit("participant-joined", self);

        ack({
          ok: true,
          selfId: socket.id,
          participants: [...room.participants].map(([id, p]) => publicParticipant(room, id, p)),
          messages: room.messages,
          state: roomState(room),
          type: meet.type,
          maxParticipants: meet.maxParticipants,
        });
      } catch (error) {
        console.error("join-room error:", error);
        ack({ error: "Could not join the meeting." });
      }
    });

    // ---------- WebRTC signaling relay ----------
    socket.on("signal", ({ to, data } = {}) => {
      const c = ctx();
      if (!c || !c.room.participants.has(to)) return; // only inside the same room
      io.to(to).emit("signal", { from: socket.id, data });
    });

    // ---------- presence ----------
    socket.on("media-state", ({ micOn, camOn } = {}) => {
      const c = ctx();
      if (!c) return;

      if (typeof micOn === "boolean") {
        if (micOn && c.room.micLocked.has(c.p.userId)) {
          socket.emit("force-mute"); // refused: the host has locked this mic
        } else {
          c.p.micOn = micOn;
        }
      }
      if (typeof camOn === "boolean") c.p.camOn = camOn;

      io.to(c.room.roomId).emit("participant-updated", publicParticipant(c.room, socket.id, c.p));
    });

    socket.on("raise-hand", ({ raised } = {}) => {
      const c = ctx();
      if (!c) return;
      c.p.handRaised = !!raised;
      io.to(c.room.roomId).emit("participant-updated", publicParticipant(c.room, socket.id, c.p));
    });

    socket.on("screen-share", ({ sharing } = {}, ack = () => {}) => {
      const c = ctx();
      if (!c) return ack({ error: "Not in a meeting." });

      if (sharing && !c.room.perms.screenShare && !canModerate(c.room, c.p)) {
        return ack({ error: "The host has turned off screen sharing." });
      }
      c.p.sharing = !!sharing;
      io.to(c.room.roomId).emit("participant-updated", publicParticipant(c.room, socket.id, c.p));
      ack({ ok: true });
    });

    // ---------- chat ----------
    socket.on("chat-message", ({ text = "", file = null } = {}, ack = () => {}) => {
      const c = ctx();
      if (!c) return ack({ error: "Not in a meeting." });

      if (!c.room.perms.chat && !canModerate(c.room, c.p)) {
        return ack({ error: "The host has turned off chat." });
      }

      const clean = String(text).slice(0, MAX_TEXT).trim();
      let safeFile = null;

      if (file) {
        const valid =
          typeof file.data === "string" &&
          file.data.startsWith("data:") &&
          typeof file.name === "string";
        const bytes = valid ? Math.floor((file.data.length * 3) / 4) : 0;

        if (!valid || bytes > MAX_FILE_BYTES) {
          return ack({ error: "File is invalid or larger than 2 MB." });
        }
        safeFile = {
          name: file.name.slice(0, 120),
          type: String(file.type || "").slice(0, 100),
          size: bytes,
          data: file.data,
        };
      }

      if (!clean && !safeFile) return;

      const msg = {
        id: crypto.randomUUID(),
        from: socket.id,
        userId: c.p.userId,
        name: c.p.name,
        text: clean,
        file: safeFile,
        at: Date.now(),
      };

      // history for late joiners keeps file names but not the file contents
      c.room.messages.push({ ...msg, file: safeFile ? { ...safeFile, data: null } : null });
      if (c.room.messages.length > 50) c.room.messages.shift();

      io.to(c.room.roomId).emit("chat-message", msg);
      ack({ ok: true });
    });

    // ---------- host / co-host moderation ----------
    socket.on("host-action", async ({ action, target, key, value } = {}, ack = () => {}) => {
      try {
        const c = ctx();
        if (!c) return ack({ error: "Not in a meeting." });
        const { room, p } = c;

        if (!canModerate(room, p)) {
          return ack({ error: "Only the host or a co-host can do that." });
        }

        const isHost = p.userId === room.hostUserId;
        const targetP = target ? room.participants.get(target) : null;
        const targetIsHost = !!targetP && targetP.userId === room.hostUserId;

        if (["mute", "allow-unmute", "remove", "make-cohost", "remove-cohost"].includes(action)) {
          if (!targetP) return ack({ error: "Participant not found." });
          if (targetIsHost && target !== socket.id) {
            return ack({ error: "You cannot do that to the host." });
          }
        }

        switch (action) {
          case "mute":
            room.micLocked.add(targetP.userId);
            targetP.micOn = false;
            io.to(target).emit("force-mute");
            io.to(room.roomId).emit("participant-updated", publicParticipant(room, target, targetP));
            break;

          case "allow-unmute":
            room.micLocked.delete(targetP.userId);
            io.to(target).emit("mic-allowed");
            io.to(room.roomId).emit("participant-updated", publicParticipant(room, target, targetP));
            break;

          case "remove": {
            room.banned.add(targetP.userId);
            io.to(target).emit("removed");
            io.sockets.sockets.get(target)?.leave(room.roomId);
            removeParticipant(room, target);
            break;
          }

          case "make-cohost":
          case "remove-cohost":
            if (!isHost) return ack({ error: "Only the host can change co-hosts." });
            if (action === "make-cohost") room.coHosts.add(targetP.userId);
            else room.coHosts.delete(targetP.userId);
            io.to(room.roomId).emit("participant-updated", publicParticipant(room, target, targetP));
            break;

          case "lock":
          case "unlock":
            room.locked = action === "lock";
            io.to(room.roomId).emit("room-state", roomState(room));
            break;

          case "set-permission": {
            if (!["screenShare", "chat"].includes(key)) return ack({ error: "Unknown permission." });
            room.perms[key] = !!value;
            io.to(room.roomId).emit("room-state", roomState(room));

            if (key === "screenShare" && !value) {
              for (const [id, part] of room.participants) {
                if (part.sharing && !canModerate(room, part)) io.to(id).emit("force-stop-share");
              }
            }
            break;
          }

          case "end": {
            if (!isHost) return ack({ error: "Only the host can end the meeting." });
            await meeting.updateOne({ roomId: room.roomId }, { endedAt: new Date() });
            io.to(room.roomId).emit("meeting-ended");
            io.in(room.roomId).socketsLeave(room.roomId);
            rooms.delete(room.roomId);
            break;
          }

          default:
            return ack({ error: "Unknown action." });
        }

        ack({ ok: true });
      } catch (error) {
        console.error("host-action error:", error);
        ack({ error: "Action failed." });
      }
    });

    socket.on("leave-room", leave);
    socket.on("disconnect", leave);
  });

  return io;
};