import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import OtpDialog from "@/components/OtpDialog";
import { Toaster } from "@/components/ui/sonner";
import "@/styles/globals.css";
import type { AppProps } from "next/app";
import { useState } from "react";
import { UserProvider } from "../lib/AuthContext";

export default function App({ Component, pageProps }: AppProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <UserProvider>
      <div className="min-h-screen bg-white text-black">
        <title>Your-Tube Clone</title>
        <Header onMenuClick={() => setMenuOpen((open) => !open)} />
        <Toaster />
        <OtpDialog />
        <div className="flex">
          <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
          <div className="min-w-0 flex-1">
            <Component {...pageProps} />
          </div>
        </div>
      </div>
    </UserProvider>
  );
}