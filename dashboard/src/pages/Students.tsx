import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Users, Eye } from "lucide-react";

interface Student {
  id: string;
  name: string;
  class: string;
  roll_number: string;
  current_cgpa: number | null;
  total_credits: number | null;
  current_semester: number | null;
  links: Array<{
    guardian: {
      id: string;
      name: string;
      telegram_chat_id: string | null;
      language: string;
    };
  }>;
  marks: Array<{
    id: string;
    subject: string;
    test_name: string;
    score: number;
    max_score: number;
    date: string;
    credits: number | null;
    grade: string | null;
    semester_id: string | null;
  }>;
  attendance: Array<{
    id: string;
    date: string;
    status: string;
  }>;
  fees: Array<{
    id: string;
    amount: number;
    due_date: string;
    paid: boolean;
  }>;
  escalations: Array<{
    id: string;
    question: string;
    status: string;
    created_at: string;
  }>;
  semester_marks: Array<{
    id: string;
    sgpa: number;
    total_credits: number;
    semester: {
      id: string;
      name: string;
      number: number;
    };
  }>;
}

export function Students() {
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "marks" | "attendance" | "fees" | "escalations" | "cgpa">("overview");

  useEffect(() => {
    fetchStudents();
  }, []);

  const fetchStudents = async () => {
    try {
      const response = await api.get("/api/teacher/students");
      if (response.data.ok) {
        setStudents(response.data.students);
      }
    } catch (error) {
      console.error("Failed to fetch students:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSelect = async (student: Student) => {
    setSelectedStudent(student);
    setActiveTab("overview");
  };

  const handleClose = () => {
    setSelectedStudent(null);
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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Students</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {students.length} student{students.length !== 1 ? "s" : ""} in your class
          </p>
        </div>
      </div>

      {selectedStudent ? (
        <div className="card max-w-4xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                <span className="text-xl font-bold text-blue-700 dark:text-blue-400">
                  {selectedStudent.name.charAt(0)}
                </span>
              </div>
              <div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-white">{selectedStudent.name}</h2>
                <p className="text-gray-500 dark:text-gray-400">Roll: {selectedStudent.roll_number} • Class: {selectedStudent.class}</p>
              </div>
            </div>
            <button
              onClick={handleClose}
              className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700/50"
            >
              <Eye className="w-5 h-5" />
            </button>
          </div>

          {/* Tabs */}
          <div className="border-b border-gray-200 dark:border-gray-700 mb-6">
            <nav className="flex gap-4" aria-label="Student tabs">
              <button
                onClick={() => setActiveTab("overview")}
                className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === "overview"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                }`}
              >
                Overview
              </button>
              <button
                onClick={() => setActiveTab("marks")}
                className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === "marks"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                }`}
              >
                Marks
              </button>
              <button
                onClick={() => setActiveTab("attendance")}
                className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === "attendance"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                }`}
              >
                Attendance
              </button>
              <button
                onClick={() => setActiveTab("fees")}
                className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === "fees"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                }`}
              >
                Fees
              </button>
              <button
                onClick={() => setActiveTab("escalations")}
                className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === "escalations"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                }`}
              >
                Escalations
              </button>
              {selectedStudent.current_cgpa && (
                <button
                  onClick={() => setActiveTab("cgpa")}
                  className={`pb-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                    activeTab === "cgpa"
                      ? "border-blue-600 text-blue-600 dark:text-blue-400"
                      : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                  }`}
                >
                  CGPA
                </button>
              )}
            </nav>
          </div>

          {/* Tab Content */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Guardian Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <h3 className="font-medium text-gray-900 dark:text-white mb-3">Guardian(s)</h3>
                  {selectedStudent.links.length === 0 ? (
                    <p className="text-gray-500 dark:text-gray-400">No linked guardians</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedStudent.links.map((link) => (
                        <div key={link.guardian.id} className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                          <p className="font-medium text-gray-900 dark:text-white">{link.guardian.name}</p>
                          <p className="text-sm text-gray-500 dark:text-gray-400">
                            {link.guardian.telegram_chat_id ? "Linked on Telegram" : "Not linked on Telegram"}
                            • Language: {link.guardian.language === "te" ? "Telugu" : "English"}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* CGPA Summary */}
                <div>
                  <h3 className="font-medium text-gray-900 dark:text-white mb-3">Academic Summary</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <p className="text-sm text-gray-500 dark:text-gray-400">Current CGPA</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {selectedStudent.current_cgpa ? selectedStudent.current_cgpa.toFixed(2) : "N/A"}
                      </p>
                    </div>
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <p className="text-sm text-gray-500 dark:text-gray-400">Total Credits</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {selectedStudent.total_credits ?? "N/A"}
                      </p>
                    </div>
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <p className="text-sm text-gray-500 dark:text-gray-400">Current Semester</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {selectedStudent.current_semester ?? "N/A"}
                      </p>
                    </div>
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <p className="text-sm text-gray-500 dark:text-gray-400">Marks Recorded</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {selectedStudent.marks.length}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Recent Marks */}
              <div>
                <h3 className="font-medium text-gray-900 dark:text-white mb-3">Recent Marks</h3>
                {selectedStudent.marks.length === 0 ? (
                  <p className="text-gray-500 dark:text-gray-400">No marks recorded</p>
                ) : (
                  <div className="table-container">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Subject</th>
                          <th>Test</th>
                          <th>Score</th>
                          <th>Max</th>
                          <th>%</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedStudent.marks.slice(0, 10).map((mark) => (
                          <tr key={mark.id}>
                            <td>{mark.subject}</td>
                            <td>{mark.test_name}</td>
                            <td>{mark.score}</td>
                            <td>{mark.max_score}</td>
                            <td>{mark.max_score > 0 ? ((mark.score / mark.max_score) * 100).toFixed(1) : "N/A"}%</td>
                            <td className="text-gray-500 dark:text-gray-400">
                              {new Date(mark.date).toLocaleDateString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "marks" && (
            <div className="space-y-4">
              <h3 className="font-medium text-gray-900 dark:text-white mb-3">All Marks</h3>
              {selectedStudent.marks.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center py-8">No marks recorded</p>
              ) : (
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Test</th>
                        <th>Score</th>
                        <th>Max</th>
                        <th>%</th>
                        <th>Credits</th>
                        <th>Grade</th>
                        <th>Semester</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStudent.marks.map((mark) => (
                        <tr key={mark.id}>
                          <td>{mark.subject}</td>
                          <td>{mark.test_name}</td>
                          <td>{mark.score}</td>
                          <td>{mark.max_score}</td>
                          <td>{mark.max_score > 0 ? ((mark.score / mark.max_score) * 100).toFixed(1) : "N/A"}%</td>
                          <td>{mark.credits ?? "—"}</td>
                          <td>{mark.grade ?? "—"}</td>
                          <td>{mark.semester_id ? `Sem ${mark.semester_id.slice(-1)}` : "—"}</td>
                          <td className="text-gray-500 dark:text-gray-400">
                            {new Date(mark.date).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "attendance" && (
            <div className="space-y-4">
              <h3 className="font-medium text-gray-900 dark:text-white mb-3">Attendance Records</h3>
              {selectedStudent.attendance.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center py-8">No attendance records</p>
              ) : (
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStudent.attendance.map((att) => (
                        <tr key={att.id}>
                          <td>{new Date(att.date).toLocaleDateString()}</td>
                          <td>
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                              att.status === "present" ? "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" :
                              att.status === "late" ? "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400" :
                              "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                            }`}>
                              {att.status.charAt(0).toUpperCase() + att.status.slice(1)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "fees" && (
            <div className="space-y-4">
              <h3 className="font-medium text-gray-900 dark:text-white mb-3">Fee Records</h3>
              {selectedStudent.fees.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center py-8">No fee records</p>
              ) : (
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Amount</th>
                        <th>Due Date</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStudent.fees.map((fee) => (
                        <tr key={fee.id}>
                          <td>₹{Number(fee.amount).toLocaleString()}</td>
                          <td>{new Date(fee.due_date).toLocaleDateString()}</td>
                          <td>
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${fee.paid ? "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"}`}>
                              {fee.paid ? "Paid" : "Unpaid"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "escalations" && (
            <div className="space-y-4">
              <h3 className="font-medium text-gray-900 dark:text-white mb-3">Escalations</h3>
              {selectedStudent.escalations.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center py-8">No escalations</p>
              ) : (
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStudent.escalations.map((esc) => (
                        <tr key={esc.id}>
                          <td className="max-w-md truncate">{esc.question}</td>
                          <td>
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                              esc.status === "open" ? "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400" : "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                            }`}>
                              {esc.status.charAt(0).toUpperCase() + esc.status.slice(1)}
                            </span>
                          </td>
                          <td className="text-gray-500 dark:text-gray-400">
                            {new Date(esc.created_at).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "cgpa" && (
            <div className="space-y-6">
              <h3 className="font-medium text-gray-900 dark:text-white mb-3">CGPA Details</h3>
              {selectedStudent.semester_marks.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-center py-8">No CGPA data available</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {selectedStudent.semester_marks.map((sem) => (
                      <div key={sem.id} className="p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                        <p className="text-sm text-gray-500 dark:text-gray-400">{sem.semester.name}</p>
                        <p className="text-3xl font-bold text-blue-600 dark:text-blue-400">
                          {Number(sem.sgpa).toFixed(2)}
                        </p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          SGPA • {sem.total_credits} credits
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="table-container">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Semester</th>
                          <th>SGPA</th>
                          <th>Credits</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedStudent.semester_marks.map((sem) => (
                          <tr key={sem.id}>
                            <td>{sem.semester.name}</td>
                            <td>{Number(sem.sgpa).toFixed(2)}</td>
                            <td>{sem.total_credits}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          {students.length === 0 ? (
            <div className="text-center py-12">
              <Users className="w-16 h-16 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
              <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No students in your class</h3>
              <p className="text-gray-500 dark:text-gray-400">Students will appear here once they are assigned to your class</p>
            </div>
          ) : (
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Roll Number</th>
                    <th>Guardians</th>
                    <th>Marks</th>
                    <th>CGPA</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((student) => (
                    <tr key={student.id} className="cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/20" onClick={() => handleSelect(student)}>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                            <span className="text-sm font-medium text-blue-700 dark:text-blue-400">
                              {student.name.charAt(0)}
                            </span>
                          </div>
                          <span className="font-medium">{student.name}</span>
                        </div>
                      </td>
                      <td>{student.roll_number}</td>
                      <td>{student.links.length}</td>
                      <td>{student.marks.length}</td>
                      <td>
                        {student.current_cgpa ? (
                          <span className="font-medium text-blue-600 dark:text-blue-400">
                            {student.current_cgpa.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td>
                        <Eye className="w-5 h-5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" />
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