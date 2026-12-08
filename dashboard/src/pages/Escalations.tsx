import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { AlertTriangle, User, Clock, Send, XCircle } from "lucide-react";

interface Escalation {
  id: string;
  studentName: string;
  studentClass: string;
  question: string;
  createdAt: string;
}

interface EscalationDetail extends Escalation {
  guardianId: string;
  guardianName: string;
  guardianLanguage: string;
}

export function Escalations() {
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [selectedEscalation, setSelectedEscalation] = useState<EscalationDetail | null>(null);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    fetchEscalations();
  }, []);

  const fetchEscalations = async () => {
    try {
      const response = await api.get("/api/teacher/escalations");
      if (response.data.ok) {
        setEscalations(response.data.escalations);
      }
    } catch (error) {
      console.error("Failed to fetch escalations:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchEscalationDetail = async (escalationId: string) => {
    try {
      const response = await api.get(`/api/teacher/escalations/${escalationId}`);
      if (response.data.ok) {
        setSelectedEscalation(response.data.escalation);
      }
    } catch (error) {
      console.error("Failed to fetch escalation detail:", error);
    }
  };

  const handleReply = async (escalationId: string, text: string) => {
    setReplying(true);
    try {
      const response = await api.post(`/api/teacher/escalations/${escalationId}/reply`, { text });
      if (response.data.ok) {
        setSelectedEscalation(null);
        setReplyText("");
        fetchEscalations();
      }
    } catch (error) {
      console.error("Failed to reply:", error);
      alert("Failed to send reply");
    } finally {
      setReplying(false);
    }
  };

  const handleSelect = (escalation: Escalation) => {
    fetchEscalationDetail(escalation.id);
  };

  const handleClose = () => {
    setSelectedEscalation(null);
    setReplyText("");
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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Escalations</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {escalations.length} open question{escalations.length !== 1 ? "s" : ""} from parents
          </p>
        </div>
      </div>

      {selectedEscalation ? (
        <div className="card max-w-2xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Escalation Details</h2>
            <button
              onClick={handleClose}
              className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700/50"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-4 mb-6">
            <div className="flex items-center gap-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
              <User className="w-10 h-10 text-blue-600 dark:text-blue-400" />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">{selectedEscalation.studentName}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Class: {selectedEscalation.studentClass}</p>
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Question</p>
              <p className="p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg text-gray-900 dark:text-white whitespace-pre-wrap">
                {selectedEscalation.question}
              </p>
            </div>

            <div className="flex items-center gap-4 text-sm text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1">
                <Clock className="w-4 h-4" />
                {new Date(selectedEscalation.createdAt).toLocaleString()}
              </span>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-gray-700 pt-6">
            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Reply to Parent</h3>
            <textarea
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              rows={4}
              className="input"
              placeholder="Type your reply here..."
              disabled={replying}
            />
            <div className="flex justify-end mt-4">
              <button
                onClick={() => handleReply(selectedEscalation.id, replyText)}
                disabled={replying || !replyText.trim()}
                className="px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                {replying ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Sending...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Send className="w-5 h-5" />
                    Send Reply
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card">
          {escalations.length === 0 ? (
            <div className="text-center py-12">
              <AlertTriangle className="w-16 h-16 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
              <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No open escalations</h3>
              <p className="text-gray-500 dark:text-gray-400">All parent questions have been addressed</p>
            </div>
          ) : (
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class</th>
                    <th>Question Preview</th>
                    <th>Received</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {escalations.map((esc) => (
                    <tr key={esc.id} className="cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/20" onClick={() => handleSelect(esc)}>
                      <td>
                        <div className="flex items-center gap-2">
                          <User className="w-5 h-5 text-gray-400" />
                          <span className="font-medium">{esc.studentName}</span>
                        </div>
                      </td>
                      <td className="text-gray-500 dark:text-gray-400">{esc.studentClass}</td>
                      <td className="max-w-xs truncate text-gray-700 dark:text-gray-300">
                        {esc.question.substring(0, 60)}{esc.question.length > 60 ? "..." : ""}
                      </td>
                      <td className="text-gray-500 dark:text-gray-400">
                        {new Date(esc.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Open</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}