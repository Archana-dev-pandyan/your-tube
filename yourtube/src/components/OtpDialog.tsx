import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

export default function OtpDialog() {
  const { pendingOtp, login, logout, clearPendingOtp } = useUser();
  const [otp, setOtp] = useState("");
  const [trust, setTrust] = useState(true);
  const [busy, setBusy] = useState(false);

  if (!pendingOtp) return null;

  const verify = async () => {
    try {
      setBusy(true);
      const res = await axiosInstance.post("/user/verify-otp", {
        challengeId: pendingOtp.challengeId,
        otp,
        trustDevice: trust,
      });
      login(res.data.result);
      clearPendingOtp();
      setOtp("");
      toast.success("Verified. Welcome back!");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    try {
      const res = await axiosInstance.post("/user/resend-otp", {
        challengeId: pendingOtp.challengeId,
      });
      toast.success(res.data.message);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not resend the code");
    }
  };

  return (
    <Dialog
      open={!!pendingOtp}
      onOpenChange={(open) => {
        if (!open) logout(); // closing the dialog cancels the sign-in
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Verify it&apos;s you</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm">
            We sent a 6-digit code to <b>{pendingOtp.maskedEmail}</b>.
          </p>
          <p className="text-xs text-gray-500">
            Reason: {pendingOtp.reasons?.join(", ")}
          </p>

          <Input
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="Enter 6-digit code"
            inputMode="numeric"
            maxLength={6}
          />

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={trust}
              onChange={(e) => setTrust(e.target.checked)}
            />
            Trust this device for 30 days
          </label>

          <div className="flex justify-between">
            <Button variant="ghost" onClick={resend} disabled={busy}>
              Resend code
            </Button>
            <Button onClick={verify} disabled={busy || otp.length !== 6}>
              {busy ? "Verifying..." : "Verify"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}