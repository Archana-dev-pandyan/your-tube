import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { useState, useRef, createContext, useEffect, useContext } from "react";
import { provider, auth } from "./firebase";
import axiosInstance from "./axiosinstance";

const UserContext = createContext();

const applyTheme = (theme) => {
  if (typeof document === "undefined" || !theme) return;
  document.documentElement.classList.toggle("dark", theme === "dark");
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [pendingOtp, setPendingOtp] = useState(null);
  const freshLoginRef = useRef(false);
    const signingInRef = useRef(false);

  const login = (userdata) => {
    setUser(userdata);
    localStorage.setItem("user", JSON.stringify(userdata));
    applyTheme(userdata?.theme);
  };

  const logout = async () => {
    setUser(null);
    setPendingOtp(null);
    localStorage.removeItem("user");
    applyTheme("light");
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Error during sign out:", error);
    }
  };

  const completeSignIn = async (firebaseuser, freshLogin) => {
    const payload = {
      email: firebaseuser.email,
      name: firebaseuser.displayName,
      image: firebaseuser.photoURL || "https://github.com/shadcn.png",
      freshLogin,
    };
    const response = await axiosInstance.post("/user/login", payload);

    if (response.data.otpRequired) {
      setPendingOtp(response.data); // OTP dialog opens; user stays logged out
      return;
    }

    setPendingOtp(null);
    login(response.data.result);
  };

    const handlegooglesignin = async () => {
    if (signingInRef.current) return; // ignore clicks while a popup is already open
    signingInRef.current = true;
    freshLoginRef.current = true; // the listener below does the server login

    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      freshLoginRef.current = false;
      const ignorable = [
        "auth/cancelled-popup-request",
        "auth/popup-closed-by-user",
      ];
      if (!ignorable.includes(error?.code)) console.error(error);
    } finally {
      signingInRef.current = false;
    }
  };

  const changeTheme = async (theme) => {
    try {
      const res = await axiosInstance.patch("/user/theme", { theme });
      login(res.data.result);
    } catch (error) {
      console.error("Theme update failed:", error);
    }
  };

  useEffect(() => {
    const unsubcribe = onAuthStateChanged(auth, async (firebaseuser) => {
      if (firebaseuser) {
        const fresh = freshLoginRef.current;
        freshLoginRef.current = false;
        try {
          await completeSignIn(firebaseuser, fresh);
        } catch (error) {
          console.error(error);
          logout();
        }
      }
    });
    return () => unsubcribe();
  }, []);

  return (
    <UserContext.Provider
      value={{
        user,
        login,
        logout,
        handlegooglesignin,
        changeTheme,
        pendingOtp,
        clearPendingOtp: () => setPendingOtp(null),
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => useContext(UserContext);