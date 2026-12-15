import { io, Socket } from "socket.io-client";
import { auth } from "./firebase";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000";

export const createCallSocket = (): Socket =>
  io(BACKEND_URL, {
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    auth: async (cb) => {
      try {
        const token = await auth.currentUser?.getIdToken();
        cb({ token });
      } catch {
        cb({ token: undefined });
      }
    },
  });