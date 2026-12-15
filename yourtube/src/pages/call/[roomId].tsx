import { useRouter } from "next/router";
import CallRoom from "@/components/CallRoom";

export default function CallPage() {
  const router = useRouter();
  const roomId = router.query.roomId;

  if (!router.isReady || typeof roomId !== "string") {
    return <div className="p-6">Loading...</div>;
  }
  return <CallRoom roomId={roomId} />;
}