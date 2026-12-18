import axios from "axios";
import { signOut } from "firebase/auth";
import { auth } from "./firebase";
import { getDeviceId } from "./deviceId";

const axiosInstance = axios.create({
  baseURL: process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000",
});

// every request carries the device ID and, when signed in, the Firebase token
axiosInstance.interceptors.request.use(
  async (config) => {
    if (typeof window !== "undefined") {
      config.headers["x-device-id"] = getDeviceId();
    }

    const currentUser = auth.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// if "Sign out of all devices" was used elsewhere, this device is signed out too
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const message = error?.response?.data?.message || "";
    if (
      typeof window !== "undefined" &&
      error?.response?.status === 401 &&
      auth.currentUser &&
      message.includes("Invalid or expired")
    ) {
      await signOut(auth);
      localStorage.removeItem("user");
      window.location.reload();
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;