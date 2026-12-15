import { useState } from "react";
import { useRouter } from "next/router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const extractRoomId = (value: string) => {
  const v = value.trim();
  const match = v.match(/call\/([a-z0-9-]+)/i);
  return (match ? match[1] : v).toLowerCase();
};

export default function CallLobby() {
  const { user } = useUser();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (type: "one-to-one" | "group") => {
    try {
      setBusy(true);
      const res = await axiosInstance.post("/call/create", { type });
      router.push(`/call/${res.data.roomId}`);
    } catch {
      toast.error("Could not create the meeting. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const join = () => {
    const roomId = extractRoomId(code);
    if (!/^[a-z0-9-]{5,20}$/.test(roomId)) {
      toast.error("Enter a valid meeting link or code.");
      return;
    }
    router.push(`/call/${roomId}`);
  };

  if (!user) {
    return <main className="flex-1 p-6">Please sign in to start or join a video call.</main>;
  }

  return (
    <main className="flex-1 p-6">
      <div className="max-w-xl space-y-8">
        <h1 className="text-2xl font-bold">Video calls</h1>

        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="font-semibold">Start a meeting</h2>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => create("one-to-one")}>
              One-to-one call
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => create("group")}>
              Group call (up to 6)
            </Button>
          </div>
        </section>

        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="font-semibold">Join with a link or code</h2>
          <div className="flex gap-2">
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="abc-defg-hij or the meeting link"
            />
            <Button onClick={join}>Join</Button>
          </div>
        </section>
      </div>
    </main>
  );
}