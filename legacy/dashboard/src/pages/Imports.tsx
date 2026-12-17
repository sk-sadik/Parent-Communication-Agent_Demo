import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api } from "../lib/api";
import { Upload, FileText, CheckCircle, XCircle, Clock, Eye, X } from "lucide-react";

const uploadSchema = z.object({
  type: z.enum(["attendance", "marks"]),
});

type UploadForm = z.infer<typeof uploadSchema>;

interface ImportBatch {
  id: string;
  fileName: string;
  type: "attendance" | "marks";
  status: "pending" | "approved" | "rejected";
  rowCount: number;
  errorCount: number;
  createdAt: string;
  approvedAt: string | null;
}

interface ImportPreview {
  batchId: string;
  fileName: string;
  type: "attendance" | "marks";
  status: "pending" | "approved" | "rejected";
  totalRows: number;
  validRows: number;
  errorRows: number;
  rows: Array<{
    rowNumber: number;
    data: Record<string, unknown>;
    error?: string;
    valid: boolean;
  }>;
  headers: string[];
}

export function Imports() {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
  } = useForm<UploadForm>({
    resolver: zodResolver(uploadSchema),
    defaultValues: { type: "attendance" },
  });

  useEffect(() => {
    fetchBatches();
  }, []);

  const fetchBatches = async () => {
    try {
      const response = await api.get("/api/teacher/import/batches");
      if (response.data.ok) {
        setBatches(response.data.batches);
      }
    } catch (error) {
      console.error("Failed to fetch import batches:", error);
    } finally {
      setLoading(false);
    }
  };

  const onUpload = async (data: UploadForm, file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", data.type);

      const response = await api.post("/api/teacher/import/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (response.data.ok) {
        setPreview(response.data.preview);
        setShowPreview(true);
        setShowUpload(false);
      } else {
        alert(response.data.error || "Upload failed");
      }
    } catch (error) {
      console.error("Upload failed:", error);
      alert("Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleApprove = async (batchId: string) => {
    setProcessing(true);
    try {
      const response = await api.post(`/api/teacher/import/${batchId}/approve`);
      if (response.data.ok) {
        setShowPreview(false);
        setPreview(null);
        fetchBatches();
      } else {
        alert(response.data.error || "Approval failed");
      }
    } catch (error) {
      console.error("Approval failed:", error);
      alert("Approval failed");
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async (batchId: string) => {
    if (!confirm("Reject this import? All data will be discarded.")) return;

    setProcessing(true);
    try {
      const response = await api.post(`/api/teacher/import/${batchId}/reject`);
      if (response.data.ok) {
        setShowPreview(false);
        setPreview(null);
        fetchBatches();
      } else {
        alert(response.data.error || "Rejection failed");
      }
    } catch (error) {
      console.error("Rejection failed:", error);
      alert("Rejection failed");
    } finally {
      setProcessing(false);
    }
  };

  const handlePreview = async (batchId: string) => {
    try {
      const response = await api.get(`/api/teacher/import/${batchId}/preview`);
      if (response.data.ok) {
        setPreview(response.data.preview);
        setShowPreview(true);
      }
    } catch (error) {
      console.error("Failed to fetch preview:", error);
      alert("Failed to load preview");
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">Pending Review</span>;
      case "approved":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">Approved</span>;
      case "rejected":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Rejected</span>;
      default:
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300">{status}</span>;
    }
  };

  const getTypeIcon = (type: string) => {
    return type === "attendance" ? (
      <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
    ) : (
      <FileText className="w-5 h-5 text-green-600 dark:text-green-400" />
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">CSV Imports</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Upload attendance or marks CSV files for your class
          </p>
        </div>
        <button
          onClick={() => { setShowUpload(true); reset(); }}
          className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 flex items-center gap-2"
        >
          <Upload className="w-5 h-5" />
          Upload CSV
        </button>
      </div>

      {/* Upload Modal */}
      {showUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-md w-full">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Upload CSV File</h2>
              <button
                onClick={() => setShowUpload(false)}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700/50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit((data) => {
              const file = (document.getElementById("csv-file") as HTMLInputElement)?.files?.[0];
              if (!file) {
                alert("Please select a file");
                return;
              }
              onUpload(data, file);
            })} className="p-6 space-y-4">
              <div>
                <label className="label">Import Type</label>
                <div className="grid grid-cols-2 gap-3">
                  <label className={`relative cursor-pointer p-3 border rounded-lg transition-colors ${
                    watch("type") === "attendance"
                      ? "border-blue-600 bg-blue-50 dark:bg-blue-900/30"
                      : "border-gray-200 dark:border-gray-700 hover:border-gray-300"
                  }`}>
                    <input
                      type="radio"
                      {...register("type")}
                      value="attendance"
                      className="sr-only"
                    />
                    <div className="flex items-center gap-3">
                      <Clock className="w-6 h-6 text-blue-600" />
                      <span className="font-medium">Attendance</span>
                    </div>
                  </label>
                  <label className={`relative cursor-pointer p-3 border rounded-lg transition-colors ${
                    watch("type") === "marks"
                      ? "border-green-600 bg-green-50 dark:bg-green-900/30"
                      : "border-gray-200 dark:border-gray-700 hover:border-gray-300"
                  }`}>
                    <input
                      type="radio"
                      {...register("type")}
                      value="marks"
                      className="sr-only"
                    />
                    <div className="flex items-center gap-3">
                      <FileText className="w-6 h-6 text-green-600" />
                      <span className="font-medium">Marks</span>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label className="label">CSV File</label>
                <input
                  type="file"
                  name="file"
                  id="csv-file"
                  accept=".csv,.xlsx,.xls"
                  required
                  className="input"
                />
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Required columns for attendance: student_id, date, status (present/absent/late)
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Required columns for marks: student_id, subject, test_name, score, max_score, date
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowUpload(false)}
                  className="px-4 py-2 rounded-lg font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  {uploading ? (
                    <span className="flex items-center gap-2">
                      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Uploading...
                    </span>
                  ) : (
                    <span className="flex items-center gap-2"><Upload className="w-5 h-5" /> Upload & Preview</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {showPreview && preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh]">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Import Preview</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">{preview.fileName} • {preview.type}</p>
              </div>
              <button
                onClick={() => { setShowPreview(false); setPreview(null); }}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700/50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
              <div className="grid grid-cols-3 gap-4 text-center">
                <div className="p-3 bg-white dark:bg-gray-800 rounded-lg">
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">{preview.totalRows}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Total Rows</p>
                </div>
                <div className="p-3 bg-white dark:bg-gray-800 rounded-lg">
                  <p className="text-2xl font-bold text-green-600 dark:text-green-400">{preview.validRows}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Valid</p>
                </div>
                <div className="p-3 bg-white dark:bg-gray-800 rounded-lg">
                  <p className="text-2xl font-bold text-red-600 dark:text-red-400">{preview.errorRows}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Errors</p>
                </div>
              </div>
            </div>

            <div className="p-6 max-h-[50vh] overflow-y-auto">
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      {preview.headers.map((h) => <th key={h}>{h}</th>)}
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 50).map((row) => (
                      <tr key={row.rowNumber} className={row.valid ? "" : "bg-red-50 dark:bg-red-900/20"}>
                        <td className="font-medium">{row.rowNumber}</td>
                        {preview.headers.map((h) => (
                          <td key={h} className="text-sm">
                            {row.data[h] as string ?? "—"}
                          </td>
                        ))}
                        <td>
                          {row.valid ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">Valid</span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Error</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {preview.rows.length > 50 && (
                      <tr>
                        <td colSpan={preview.headers.length + 2} className="text-center text-gray-500 dark:text-gray-400 py-4">
                          Showing first 50 of {preview.rows.length} rows
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-6 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3">
              <>
                {preview.status === "pending" && (
                  <>
                    <button
                      onClick={() => handleReject(preview.batchId)}
                      disabled={processing}
                      className="px-4 py-2 rounded-lg font-medium bg-red-600 text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                    >
                      <XCircle className="w-5 h-5 mr-2" />
                      Reject
                    </button>
                    <button
                      onClick={() => handleApprove(preview.batchId)}
                      disabled={processing || preview.validRows === 0}
                      className="px-4 py-2 rounded-lg font-medium bg-green-600 text-white hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2"
                    >
                      {processing ? (
                        <span className="flex items-center gap-2">
                          <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                          Processing...
                        </span>
                      ) : (
                        <span className="flex items-center gap-2"><CheckCircle className="w-5 h-5" /> Approve & Import</span>
                      )}
                    </button>
                  </>
                )}
                {preview.status === "approved" && (
                  <span className="flex items-center gap-2 text-green-600 dark:text-green-400">
                    <CheckCircle className="w-5 h-5" />
                    Approved - {preview.validRows} rows imported
                  </span>
                )}
                {preview.status === "rejected" && (
                  <span className="flex items-center gap-2 text-red-600 dark:text-red-400">
                    <XCircle className="w-5 h-5" />
                    Rejected
                  </span>
                )}
              </>
            </div>
          </div>
        </div>
      )}

      {/* Batches List */}
      <div className="card">
        {batches.length === 0 ? (
          <div className="text-center py-12">
            <Upload className="w-16 h-16 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No imports yet</h3>
            <p className="text-gray-500 dark:text-gray-400 mb-6">Upload your first CSV file to get started</p>
            <button
              onClick={() => { setShowUpload(true); reset(); }}
              className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              <Upload className="w-5 h-5 mr-2" />
              Upload CSV
            </button>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Rows</th>
                  <th>Errors</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id}>
                    <td className="font-medium truncate max-w-xs">{batch.fileName}</td>
                    <td className="flex items-center gap-2">
                      {getTypeIcon(batch.type)}
                      <span className="capitalize">{batch.type}</span>
                    </td>
                    <td>{getStatusBadge(batch.status)}</td>
                    <td>{batch.rowCount}</td>
                    <td>{batch.errorCount}</td>
                    <td className="text-gray-500 dark:text-gray-400">
                      {new Date(batch.createdAt).toLocaleDateString()}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handlePreview(batch.id)}
                          className="p-2 text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors"
                          title="Preview"
                        >
                          <Eye className="w-5 h-5" />
                        </button>
                        {batch.status === "pending" && (
                          <>
                            <button
                              onClick={() => handleApprove(batch.id)}
                              className="p-2 text-green-600 hover:text-green-700 dark:text-green-400 dark:hover:text-green-300 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/30 transition-colors"
                              title="Approve"
                            >
                              <CheckCircle className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleReject(batch.id)}
                              className="p-2 text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                              title="Reject"
                            >
                              <XCircle className="w-5 h-5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}