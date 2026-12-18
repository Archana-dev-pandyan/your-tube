import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const statusStyle: Record<string, string> = {
  success: "bg-green-100 text-green-700",
  otp_verified: "bg-green-100 text-green-700",
  otp_required: "bg-yellow-100 text-yellow-700",
  otp_failed: "bg-red-100 text-red-700",
  session_revoked: "bg-gray-200 text-gray-700",
};

export default function SecurityPage() {
  const { user, logout, changeTheme } = useUser();
  const [data, setData] = useState<any>(null);

  const load = async () => {
    try {
      const res = await axiosInstance.get("/user/security");
      setData(res.data);
    } catch (error) {
      console.error("Error loading security data:", error);
    }
  };

  useEffect(() => {
    if (user) load();
  }, [user]);

  const revoke = async (device: any) => {
    try {
      await axiosInstance.delete(`/user/security/devices/${device.id}`);
      toast.success("Device removed");
      if (device.current) {
        logout(); // removing this browser ends its session
      } else {
        load();
      }
    } catch {
      toast.error("Could not remove the device");
    }
  };
    const signOutAll = async () => {
    if (!window.confirm("Sign out of all devices and remove every trusted device?")) return;
    try {
      await axiosInstance.post("/user/security/sign-out-all");
      toast.success("Signed out of all devices");
      logout();
    } catch {
      toast.error("Could not sign out of all devices");
    }
  };

  if (!user) {
    return <main className="flex-1 p-6">Please sign in to view account security.</main>;
  }

  return (
    <main className="flex-1 p-6">
      <div className="max-w-5xl space-y-8">
        <h1 className="text-2xl font-bold">Account security</h1>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Theme</h2>
          <div className="flex gap-2">
            {["light", "dark"].map((t) => (
              <Button
                key={t}
                size="sm"
                variant={user.theme === t ? "default" : "outline"}
                className="capitalize"
                onClick={() => changeTheme(t)}
              >
                {t}
              </Button>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            Light is applied automatically for sign-ins between 5:00 AM and 12:00 PM IST,
            dark otherwise. Your manual choice is remembered.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold mb-2">Trusted devices</h2>
                    <Button variant="destructive" size="sm" className="mb-3" onClick={signOutAll}>
            Sign out of all devices
          </Button>
          {!data || data.devices.length === 0 ? (
            <p className="text-sm text-gray-500">No trusted devices.</p>
          ) : (
            <div className="space-y-2">
              {data.devices.map((d: any) => (
                <div key={d.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {d.browser} on {d.os}
                      {d.current && <span className="ml-2 text-xs text-green-600">(this device)</span>}
                    </p>
                    <p className="text-gray-500">
                      {d.deviceType}
                      {d.deviceModel ? ` • ${d.deviceModel}` : ""} • Trusted until{" "}
                      {d.trustedUntil ? new Date(d.trustedUntil).toDateString() : "-"}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => revoke(d)}>
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-lg font-semibold mb-2">Login history</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-2">Date and time</th>
                  <th>Status</th>
                  <th>IP</th>
                  <th>Location</th>
                  <th>Browser / OS</th>
                  <th>Device</th>
                </tr>
              </thead>
              <tbody>
                {data?.history?.map((h: any) => (
                  <tr key={h._id} className="border-b align-top">
                    <td className="py-2">{new Date(h.createdAt).toLocaleString()}</td>
                    <td>
                      <span className={`rounded px-2 py-0.5 text-xs ${statusStyle[h.status] || ""}`}>
                        {h.status.replace("_", " ")}
                      </span>
                      {h.reason && <p className="text-xs text-gray-500">{h.reason}</p>}
                    </td>
                    <td>{h.ip}</td>
                    <td>{[h.city, h.state, h.country].filter(Boolean).join(", ")}</td>
                    <td>
                      {h.browser} {h.browserVersion} / {h.os}
                    </td>
                    <td>
                      {h.deviceType}
                      {h.deviceModel ? ` (${h.deviceModel})` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}