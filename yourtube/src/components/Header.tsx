import { Bell, Menu, Mic, Search, User, VideoIcon, Moon, Sun } from "lucide-react";
import React, { useEffect, useState } from "react";
import { Button } from "./ui/button";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import axiosInstance from "@/lib/axiosinstance";
import { Input } from "./ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import Channeldialogue from "./Channeldialogue";
import { useRouter } from "next/router";
import { useUser } from "@/lib/AuthContext";

const Header = ({ onMenuClick }: { onMenuClick?: () => void }) => {
 const { user, logout, handlegooglesignin, changeTheme } = useUser();
  // const user: any = {
  //   id: "1",
  //   name: "John Doe",
  //   email: "john@example.com",
  //   image: "https://github.com/shadcn.png?height=32&width=32",
  // };
  const [searchQuery, setSearchQuery] = useState("");
  const [isdialogeopen, setisdialogeopen] = useState(false);
  const router = useRouter();
    const [listening, setListening] = useState(false);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [seenAt, setSeenAt] = useState(0);

  const startVoiceSearch = () => {
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      alert("Voice search is not supported in this browser. Please use Chrome or Edge.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (e: any) => {
      const text = e.results[0][0].transcript;
      setSearchQuery(text);
      router.push(`/search?q=${encodeURIComponent(text)}`);
    };
    rec.start();
  };

  useEffect(() => {
    setSeenAt(Number(localStorage.getItem("notif-seen") || 0));
  }, []);

  const loadNotifs = async () => {
    try {
      const res = await axiosInstance.get("/comment/notifications/me");
      setNotifs(res.data);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (user) loadNotifs();
  }, [user]);

  const unread = notifs.filter((n) => new Date(n.at).getTime() > seenAt).length;

  const onBellOpen = (open: boolean) => {
    if (open) {
      loadNotifs();
    } else {
      const t = Date.now();
      localStorage.setItem("notif-seen", String(t));
      setSeenAt(t);
    }
  };
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };
  const handleKeypress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSearch(e as any);
    }
  };
  return (
   <header className="flex items-center justify-between gap-2 px-2 sm:px-4 py-2 bg-white border-b">
     <div className="flex items-center gap-1 sm:gap-4 shrink-0">
        <Button variant="ghost" size="icon" onClick={onMenuClick}>
          <Menu className="w-6 h-6" />
        </Button>
        <Link href="/" className="flex items-center gap-1">
          <div className="bg-red-600 p-1 rounded">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="white">
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
            </svg>
          </div>
          <span className="hidden sm:inline text-xl font-medium">YourTube</span>
         <span className="hidden sm:inline text-xs text-gray-400 ml-1">IN</span>
        </Link>
      </div>
      <form
        onSubmit={handleSearch}
       className="flex items-center gap-2 flex-1 min-w-0 max-w-2xl mx-1 sm:mx-4"
      >
        <div className="flex flex-1 min-w-0">
          <Input
            type="search"
            placeholder="Search"
            value={searchQuery}
            onKeyPress={handleKeypress}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="rounded-l-full border-r-0 focus-visible:ring-0"
          />
          <Button
            type="submit"
            className="rounded-r-full px-3 sm:px-6 bg-gray-50 hover:bg-gray-100 text-gray-600 border border-l-0"
          >
            <Search className="w-5 h-5" />
          </Button>
        </div>
               <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`rounded-full ${listening ? "bg-red-100 text-red-600" : ""}`}
          onClick={startVoiceSearch}
          title="Search with your voice"
        >
          <Mic className="w-5 h-5" />
        </Button>
      </form>
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {user ? (
          <>
            
                          <Button
              variant="ghost"
              size="icon"
              onClick={() => changeTheme(user.theme === "dark" ? "light" : "dark")}
              title="Switch theme"
            >
              {user.theme === "dark" ? (
                <Sun className="w-6 h-6" />
              ) : (
                <Moon className="w-6 h-6" />
              )}
            </Button>
                          <Link href="/call" className="hidden sm:block">
              <Button variant="ghost" size="icon" title="Video call">
                <VideoIcon className="w-6 h-6" />
              </Button>
            </Link>

            <DropdownMenu onOpenChange={onBellOpen}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative hidden sm:inline-flex" title="Notifications">
                  <Bell className="w-6 h-6" />
                  {unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-600 px-1.5 text-[10px] text-white">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 max-h-96 overflow-y-auto">
                {notifs.length === 0 ? (
                  <p className="p-4 text-sm text-gray-500">No notifications yet.</p>
                ) : (
                  notifs.map((n) => (
                    <DropdownMenuItem key={n.id} asChild>
                      <Link href={`/watch/${n.videoId}`} className="flex flex-col items-start gap-0.5">
                        <span className="text-sm">
                          <b>{n.from}</b>{" "}
                          {n.type === "reply" ? "replied to your comment" : "mentioned you"}
                        </span>
                        <span className="line-clamp-1 text-xs text-gray-500">{n.text}</span>
                        <span className="text-xs text-gray-400">
                          {formatDistanceToNow(new Date(n.at))} ago
                        </span>
                      </Link>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="relative h-8 w-8 rounded-full"
                >
                  <Avatar className="h-8 w-8">
                    <AvatarImage src={user.image} />
                    <AvatarFallback>{user.name?.[0] || "U"}</AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" align="end" forceMount>
                {user?.channelname ? (
                  <DropdownMenuItem asChild>
                    <Link href={`/channel/${user?._id}`}>Your channel</Link>
                  </DropdownMenuItem>
                ) : (
                  <div className="px-2 py-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => setisdialogeopen(true)}
                    >
                      Create Channel
                    </Button>
                  </div>
                )}
                <DropdownMenuItem asChild>
                  <Link href="/history">History</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/liked">Liked videos</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/watch-later">Watch later</Link>
                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                  <Link href="/downloads">Downloads</Link>
                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                  <Link href="/subscription">Subscription</Link>
                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                  <Link href="/call">Video call</Link>
                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                  <Link href="/security">Account security</Link>
                </DropdownMenuItem>
                {user?.role === "admin" && (
  <DropdownMenuItem asChild>
    <Link href="/admin/reports">Moderation</Link>
  </DropdownMenuItem>
)}

                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout}>Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <Button
              className="flex items-center gap-2"
              onClick={handlegooglesignin}
            >
              <User className="w-4 h-4" />
              Sign in
            </Button>
          </>
        )}{" "}
      </div>
      <Channeldialogue
        isopen={isdialogeopen}
        onclose={() => setisdialogeopen(false)}
        mode="create"
      />
    </header>
  );
};

export default Header;