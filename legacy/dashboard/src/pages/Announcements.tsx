import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api } from "../lib/api";
import { Megaphone, Plus, Edit, Trash2, Save, Send, X, CheckCircle, XCircle } from "lucide-react";

const announcementSchema = z.object({
  text: z.string().min(1, "Announcement text is required").max(1200, "Maximum 1200 characters"),
});

type AnnouncementForm = z.infer<typeof announcementSchema>;

interface Announcement {
  id: string;
  class: string;
  text: string;
  status: "draft" | "approved" | "rejected";
  createdAt: string;
  deliveredAt: string | null;
  usedAi: boolean;
}

export function Announcements() {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<AnnouncementForm>({
    resolver: zodResolver(announcementSchema),
  });

  useEffect(() => {
    fetchAnnouncements();
  }, []);

  const fetchAnnouncements = async () => {
    try {
      const response = await api.get("/api/teacher/announcements");
      if (response.data.ok) {
        setAnnouncements(response.data.announcements);
      }
    } catch (error) {
      console.error("Failed to fetch announcements:", error);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data: AnnouncementForm) => {
    setSubmitting(true);
    try {
      if (editingId) {
        const response = await api.put(`/api/teacher/announcements/${editingId}`, { text: data.text });
        if (response.data.ok) {
          setEditingId(null);
          setShowForm(false);
          fetchAnnouncements();
        }
      } else {
        const response = await api.post("/api/teacher/announcements", { text: data.text });
        if (response.data.ok) {
          setShowForm(false);
          fetchAnnouncements();
        }
      }
      reset();
    } catch (error) {
      console.error("Failed to save announcement:", error);
      alert("Failed to save announcement");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (announcement: Announcement) => {
    setEditingId(announcement.id);
    setShowForm(true);
    setValue("text", announcement.text);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this announcement?")) return;

    try {
      const response = await api.post(`/api/teacher/announcements/${id}/reject`);
      if (response.data.ok) {
        fetchAnnouncements();
      }
    } catch (error) {
      console.error("Failed to delete announcement:", error);
      alert("Failed to delete announcement");
    }
  };

  const handleApprove = async (id: string) => {
    if (!confirm("Approve and send this announcement to all parents in the class?")) return;

    try {
      const response = await api.post(`/api/teacher/announcements/${id}/approve`);
      if (response.data.ok) {
        fetchAnnouncements();
      }
    } catch (error) {
      console.error("Failed to approve announcement:", error);
      alert("Failed to approve announcement");
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "draft":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">Draft</span>;
      case "approved":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">Approved</span>;
      case "rejected":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Rejected</span>;
      default:
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300">{status}</span>;
    }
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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Announcements</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Create and manage class announcements
          </p>
        </div>
        <button
          onClick={() => { setEditingId(null); reset(); setShowForm(true); }}
          className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 flex items-center gap-2"
        >
          <Plus className="w-5 h-5" />
          New Announcement
        </button>
      </div>

      {/* Form Modal */}
      {(showForm || editingId) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                {editingId ? "Edit Announcement" : "New Announcement"}
              </h2>
              <button
                onClick={() => { setShowForm(false); setEditingId(null); reset(); }}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700/50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
              <div>
                <label htmlFor="text" className="label">
                  Announcement Text
                </label>
                <textarea
                  id="text"
                  {...register("text")}
                  rows={6}
                  className="input"
                  placeholder="Enter your announcement..."
                  maxLength={1200}
                />
                <p className="text-right text-sm text-gray-500 dark:text-gray-400">
                  {errors.text?.message || `${1200 - (watch("text")?.length || 0)} characters remaining`}
                </p>
                {errors.text && (
                  <p className="text-sm text-red-600 dark:text-red-400">{errors.text.message}</p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => { setShowForm(false); setEditingId(null); reset(); }}
                  className="px-4 py-2 rounded-lg font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Saving...
                    </span>
                  ) : editingId ? (
                    <span className="flex items-center gap-2"><Save className="w-5 h-5" /> Update</span>
                  ) : (
                    <span className="flex items-center gap-2"><Save className="w-5 h-5" /> Create Draft</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Announcements List */}
      <div className="card">
        {announcements.length === 0 ? (
          <div className="text-center py-12">
            <Megaphone className="w-16 h-16 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No announcements yet</h3>
            <p className="text-gray-500 dark:text-gray-400 mb-6">Create your first announcement to get started</p>
            <button
              onClick={() => { setEditingId(null); reset(); setShowForm(true); }}
              className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              <Plus className="w-5 h-5 mr-2" />
              Create Announcement
            </button>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Text Preview</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Delivered</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {announcements.map((ann) => (
                  <tr key={ann.id}>
                    <td className="max-w-md truncate text-gray-700 dark:text-gray-300">
                      {ann.text}
                    </td>
                    <td>{getStatusBadge(ann.status)}</td>
                    <td className="text-gray-500 dark:text-gray-400">
                      {new Date(ann.createdAt).toLocaleString()}
                    </td>
                    <td className="text-gray-500 dark:text-gray-400">
                      {ann.deliveredAt ? new Date(ann.deliveredAt).toLocaleString() : "—"}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        {ann.status === "draft" && (
                          <>
                            <button
                              onClick={() => handleEdit(ann)}
                              className="p-2 text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors"
                              title="Edit"
                            >
                              <Edit className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleApprove(ann.id)}
                              className="p-2 text-green-600 hover:text-green-700 dark:text-green-400 dark:hover:text-green-300 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/30 transition-colors"
                              title="Approve & Send"
                            >
                              <Send className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleDelete(ann.id)}
                              className="p-2 text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                              title="Reject/Delete"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </>
                        )}
                        {ann.status === "approved" && (
                          <span className="text-green-600 dark:text-green-400">
                            <CheckCircle className="w-5 h-5" />
                          </span>
                        )}
                        {ann.status === "rejected" && (
                          <span className="text-red-600 dark:text-red-400">
                            <XCircle className="w-5 h-5" />
                          </span>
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