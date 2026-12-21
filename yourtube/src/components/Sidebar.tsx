import { Home, Compass, PlaySquare, Clock, ThumbsUp, History, User, Download,Crown ,ShieldCheck,Video} from "lucide-react";
import Link from "next/link";
import React, { useState } from "react";
import { Button } from "./ui/button";
import Channeldialogue from "./Channeldialogue";
import { useUser } from "@/lib/AuthContext";

const Sidebar = ({ open = false, onClose = () => {} }: { open?: boolean; onClose?: () => void }) => {
  const { user } = useUser();

  const [isdialogeopen, setisdialogeopen] = useState(false);
 return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={onClose} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 overflow-y-auto border-r bg-white p-2 transition-transform duration-200 md:static md:z-auto md:min-h-screen md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
<nav className="space-y-1" onClick={onClose}>
        <Link href="/">
          <Button variant="ghost" className="w-full justify-start">
            <Home className="w-5 h-5 mr-3" />
            Home
          </Button>
        </Link>
        <Link href="/explore">
          <Button variant="ghost" className="w-full justify-start">
            <Compass className="w-5 h-5 mr-3" />
            Explore
          </Button>
        </Link>
        
                      <Link href="/call">
                <Button variant="ghost" className="w-full justify-start">
                  <Video className="w-5 h-5 mr-3" />
                  Video call
                </Button>
              </Link>

        {user && (
          <>
            <div className="border-t pt-2 mt-2">
              <Link href="/history">
                <Button variant="ghost" className="w-full justify-start">
                  <History className="w-5 h-5 mr-3" />
                  History
                </Button>
              </Link>
              <Link href="/liked">
                <Button variant="ghost" className="w-full justify-start">
                  <ThumbsUp className="w-5 h-5 mr-3" />
                  Liked videos
                </Button>
              </Link>
              <Link href="/watch-later">
                <Button variant="ghost" className="w-full justify-start">
                  <Clock className="w-5 h-5 mr-3" />
                  Watch later
                </Button>
              </Link>
                            <Link href="/downloads">
                <Button variant="ghost" className="w-full justify-start">
                  <Download className="w-5 h-5 mr-3" />
                  Downloads
                </Button>
              </Link>
                            <Link href="/subscription">
                <Button variant="ghost" className="w-full justify-start">
                  <Crown className="w-5 h-5 mr-3" />
                  Subscription
                </Button>
              </Link>
                            <Link href="/security">
                <Button variant="ghost" className="w-full justify-start">
                  <ShieldCheck className="w-5 h-5 mr-3" />
                  Account security
                </Button>
              </Link>
              {user?.channelname ? (
                <Link href={`/channel/${user._id}`}>
                  <Button variant="ghost" className="w-full justify-start">
                    <User className="w-5 h-5 mr-3" />
                    Your channel
                  </Button>
                </Link>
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
            </div>
          </>
        )}
      </nav>
      <Channeldialogue
          isopen={isdialogeopen}
          onclose={() => setisdialogeopen(false)}
          mode="create"
        />
      </aside>
    </>
  );
}
export default Sidebar;