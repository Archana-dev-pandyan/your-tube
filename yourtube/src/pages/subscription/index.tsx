import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const loadRazorpay = () =>
  new Promise<boolean>((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

export default function SubscriptionPage() {
  const { user } = useUser();
  const [plans, setPlans] = useState<any>({});
  const [me, setMe] = useState<any>(null);
  const [period, setPeriod] = useState("monthly");
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

    const load = async () => {
    try {
      if (user) {
        const sync = await axiosInstance.post("/subscription/sync");
        if (sync.data.activated > 0) {
          toast.success("We found a payment you made earlier and activated your plan.");
        }
      }
      const p = await axiosInstance.get("/subscription/plans");
      setPlans(p.data);
      if (user) {
        const m = await axiosInstance.get("/subscription/me");
        setMe(m.data);
      }
    } catch (error) {
      console.error("Error loading subscription data:", error);
    }
  };

  useEffect(() => {
    load();
  }, [user]);

    const buy = async (plan: string, confirmDowngrade = false) => {
    if (!user) {
      toast.error("Please sign in to subscribe.");
      return;
    }

    try {
      setBusyPlan(plan);

      const ok = await loadRazorpay();
      if (!ok) {
        toast.error("Could not load Razorpay. Check your internet connection.");
        return;
      }

          let data: any;
      try {
        const res = await axiosInstance.post("/subscription/create-order", {
          plan,
          period,
          confirmDowngrade,
        });
        data = res.data;
      } catch (err: any) {
        if (err?.response?.status === 409 && err.response.data?.needsConfirm) {
          setBusyPlan(null);
          if (window.confirm(err.response.data.message + "\n\nContinue?")) {
            buy(plan, true);
          }
          return;
        }
        throw err;
      }

      const rzp = new (window as any).Razorpay({
        key: data.key,
        amount: data.amount,
        currency: data.currency,
        order_id: data.orderId,
        name: "YourTube",
        description: `${plan.toUpperCase()} - ${period}`,
        prefill: { name: user.name, email: user.email },
        handler: async (response: any) => {
          try {
            await axiosInstance.post("/subscription/verify", response);
            toast.success("Payment verified. Your plan is active! Invoice sent to your email.");
            load();
          } catch {
            toast.error(
              "Payment received but verification failed. Refresh in a minute or contact support."
            );
          }
        },
        modal: {
          ondismiss: () => {
            axiosInstance
              .post("/subscription/payment-issue", {
                orderId: data.orderId,
                status: "cancelled",
                reason: "User closed the payment window",
              })
              .catch(() => {});
            setBusyPlan(null);
          },
        },
      });

      rzp.on("payment.failed", (resp: any) => {
        axiosInstance
          .post("/subscription/payment-issue", {
            orderId: data.orderId,
            status: "failed",
            reason: resp?.error?.description || "Payment failed",
          })
          .catch(() => {});
        toast.error(resp?.error?.description || "Payment failed. Please try again.");
      });

      rzp.open();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Something went wrong");
    } finally {
      setBusyPlan(null);
    }
  };

  const cancel = async () => {
    try {
      const res = await axiosInstance.post("/subscription/cancel");
      toast.success(res.data.message);
      load();
    } catch {
      toast.error("Could not cancel renewal.");
    }
  };

    const RANK: Record<string, number> = { free: 0, bronze: 1, silver: 2, gold: 3 };
  const buttonLabel = (key: string) => {
    const current = me?.plan || "free";
    if (key === current) return "Renew";
    return RANK[key] > RANK[current] ? "Upgrade" : "Downgrade";
  };
  return (
    <main className="flex-1 p-6">
      <div className="max-w-5xl space-y-6">
        <h1 className="text-2xl font-bold">Subscription</h1>

        {/* Dashboard */}
        {me && (
          <div className="rounded-lg border p-4 space-y-1 text-sm">
            <p>
              Current plan: <b className="uppercase">{me.plan}</b>
            </p>
            {me.expiry && (
              <p>
                Valid until {new Date(me.expiry).toDateString()} ({me.daysLeft} days left)
              </p>
            )}
            {me.nextRenewal && (
              <p>Next renewal: {new Date(me.nextRenewal).toDateString()}</p>
            )}
            <ul className="list-disc ml-5 pt-1">
              {me.features.map((f: string) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            {me.plan !== "free" && me.autoRenew && (
              <Button variant="outline" size="sm" className="mt-2" onClick={cancel}>
                Cancel renewal
              </Button>
            )}
          </div>
        )}

        {/* Period switch */}
        <div className="flex gap-2">
          {["monthly", "quarterly", "yearly"].map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? "default" : "outline"}
              className="capitalize"
              onClick={() => setPeriod(p)}
            >
              {p}
            </Button>
          ))}
        </div>

        {/* Plan comparison */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {Object.entries(plans).map(([key, p]: any) => (
            <div key={key} className="rounded-lg border p-4 space-y-3">
              <h3 className="font-bold">{p.name}</h3>
              <p className="text-2xl">
                {key === "free" ? "₹0" : `₹${p.prices[period]}`}
              </p>
              <ul className="text-sm list-disc ml-4 space-y-1">
                {p.features.map((f: string) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              {key !== "free" && (
                <Button
                  className="w-full"
                  disabled={busyPlan === key}
                  onClick={() => buy(key)}
                >
                  {busyPlan === key
                    ? "Please wait..."
                    : buttonLabel(key)}
                </Button>
              )}
            </div>
          ))}
        </div>

        {/* Billing history */}
        {me?.billingHistory?.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold mb-2">Billing history</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2">Invoice</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Payment ID</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {me.billingHistory.map((b: any) => (
                    <tr key={b._id} className="border-b">
                      <td className="py-2">{b.invoiceNumber}</td>
                      <td className="capitalize">{b.plan} ({b.period})</td>
                      <td>₹{b.amount}</td>
                      <td>{b.paymentId}</td>
                      <td>{new Date(b.startDate).toDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}