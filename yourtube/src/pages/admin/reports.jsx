
import { useEffect, useState } from "react";
import axiosInstance from "@/lib/axiosinstance";

export default function AdminReportsPage() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adminNotes, setAdminNotes] = useState({});
  const [processingId, setProcessingId] = useState(null);

  const loadReports = async () => {
    try {
      setLoading(true);
      setError("");

      const res = await axiosInstance.get("/comment/admin/reports");
      setReports(res.data.reports || []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const handleModeration = async (reportId, action) => {
    try {
      setProcessingId(reportId);

      await axiosInstance.patch(`/comment/admin/reports/${reportId}`, {
        action,
        adminNote: adminNotes[reportId] || "",
      });

      await loadReports();
    } catch (err) {
      alert(err.response?.data?.message || "Unable to process this report.");
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="min-h-screen p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Comment Moderation</h1>
        <button onClick={loadReports} className="rounded-lg border px-4 py-2 text-sm">
          Refresh
        </button>
      </div>

      {loading && <p>Loading reports...</p>}

      {error && (
        <p className="rounded-lg bg-red-100 p-3 text-red-700">{error}</p>
      )}

      {!loading && !error && (
        <>
          <p className="text-sm text-gray-500">
            Pending reports: {reports.filter((r) => r.status === "pending").length}
          </p>

          {reports.length === 0 ? (
            <p className="rounded-lg border p-6">No reports available.</p>
          ) : (
            <div className="space-y-4">
              {reports.map((report) => (
                <div key={report._id} className="space-y-4 rounded-xl border p-5">
                  <h2 className="font-semibold">Report reason: {report.reason}</h2>

                  <p>
                    Status: <strong>{report.status}</strong>
                  </p>

                  <div className="rounded-lg bg-gray-100 p-4">
                    <p>
                      {report.commentId?.commentbody ||
                        "Reported comment/reply is unavailable."}
                    </p>
                    <p className="mt-2 text-sm">
                      Author: {report.commentId?.usercommented || "Unknown"}
                    </p>
                  </div>

                  <p>
                    <strong>Reported by:</strong>{" "}
                    {report.reportedBy?.name || "Unknown"}
                  </p>

                  <p>
                    <strong>Email:</strong>{" "}
                    {report.reportedBy?.email || "Unavailable"}
                  </p>

                  <p>
                    <strong>Description:</strong>{" "}
                    {report.description || "No additional details"}
                  </p>

                  <p>
                    <strong>Date:</strong>{" "}
                    {new Date(report.createdAt).toLocaleString()}
                  </p>

                  <textarea
                    placeholder="Admin note (optional)"
                    value={adminNotes[report._id] || ""}
                    onChange={(e) =>
                      setAdminNotes((prev) => ({
                        ...prev,
                        [report._id]: e.target.value,
                      }))
                    }
                    maxLength={500}
                    className="w-full rounded-lg border p-3"
                  />

                  <div className="flex flex-wrap gap-2">
                    {report.status === "pending" && (
                      <>
                        <button
                          onClick={() => handleModeration(report._id, "hide")}
                          disabled={processingId === report._id}
                          className="rounded-lg bg-red-600 px-4 py-2 text-white disabled:opacity-50"
                        >
                          Hide content
                        </button>

                        <button
                          onClick={() => handleModeration(report._id, "dismiss")}
                          disabled={processingId === report._id}
                          className="rounded-lg border px-4 py-2 disabled:opacity-50"
                        >
                          Dismiss report
                        </button>
                      </>
                    )}

                    {report.status === "action_taken" && (
                      <button
                        onClick={() => handleModeration(report._id, "restore")}
                        disabled={processingId === report._id}
                        className="rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50"
                      >
                        Restore content
                      </button>
                    )}
                  </div>

                  {processingId === report._id && <p>Processing...</p>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
