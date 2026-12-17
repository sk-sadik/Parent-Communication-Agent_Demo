import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { AlertTriangle, Megaphone, Users, Upload, Clock } from "lucide-react";
import { NavLink } from "react-router-dom";

interface Stats {
  openEscalations: number;
  pendingAnnouncements: number;
  studentsInClass: number;
  assignedClass?: string;
}

interface RecentActivity {
  id: string;
  type: "escalation" | "announcement" | "import";
  title: string;
  status: "open" | "pending" | "approved" | "rejected" | "completed";
  createdAt: string;
}

export function Dashboard() {
  const [stats, setStats] = useState<Stats>({
    openEscalations: 0,
    pendingAnnouncements: 0,
    studentsInClass: 0,
  });
  const [recentActivity, setRecentActivity] = useState<RecentActivity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const [statsRes, escalationsRes, announcementsRes] = await Promise.all([
          api.get("/api/teacher/stats"),
          api.get("/api/teacher/escalations"),
          api.get("/api/teacher/announcements"),
        ]);

        if (statsRes.data.ok) {
          setStats(statsRes.data.stats);
        }
        if (escalationsRes.data.ok) {
          const escalations = escalationsRes.data.escalations.slice(0, 3).map((e: any) => ({
            id: e.id,
            type: "escalation" as const,
            title: `Question from parent of ${e.studentName}`,
            status: "open" as const,
            createdAt: e.createdAt,
          }));
          setRecentActivity((prev) => [...prev, ...escalations]);
        }
        if (announcementsRes.data.ok) {
          const announcements = announcementsRes.data.announcements.slice(0, 3).map((a: any) => ({
            id: a.id,
            type: "announcement" as const,
            title: a.text.substring(0, 50) + "...",
            status: a.status,
            createdAt: a.createdAt,
          }));
          setRecentActivity((prev) => [...prev, ...announcements]);
        }
      } catch (error) {
        console.error("Failed to fetch dashboard data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, []);

  const statCards = [
    {
      name: "Open Escalations",
      value: stats.openEscalations,
      icon: AlertTriangle,
      color: "text-red-600 bg-red-100 dark:bg-red-900/30 dark:text-red-400",
      href: "/escalations",
    },
    {
      name: "Pending Announcements",
      value: stats.pendingAnnouncements,
      icon: Megaphone,
      color: "text-yellow-600 bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-400",
      href: "/announcements",
    },
    {
      name: "Students in Class",
      value: stats.studentsInClass,
      icon: Users,
      color: "text-blue-600 bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400",
      href: "/students",
    },
    {
      name: "CSV Imports",
      value: 0,
      icon: Upload,
      color: "text-green-600 bg-green-100 dark:bg-green-900/30 dark:text-green-400",
      href: "/imports",
    },
  ];

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "open":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Open</span>;
      case "pending":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">Pending</span>;
      case "approved":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">Approved</span>;
      case "rejected":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">Rejected</span>;
      case "completed":
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">Completed</span>;
      default:
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300">{status}</span>;
    }
  };

  const getActivityIcon = (type: string) => {
    switch (type) {
      case "escalation":
        return <AlertTriangle className="w-5 h-5 text-red-600" />;
      case "announcement":
        return <Megaphone className="w-5 h-5 text-yellow-600" />;
      case "import":
        return <Upload className="w-5 h-5 text-green-600" />;
      default:
        return <Clock className="w-5 h-5 text-gray-600" />;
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
    <div className="space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {stats.assignedClass
              ? `Class ${stats.assignedClass} - Welcome back!`
              : "Welcome back! No class assigned yet."}
          </p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat) => (
          <NavLink
            key={stat.name}
            to={stat.href}
            className="card hover:shadow-md transition-shadow"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">{stat.name}</p>
                <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">{stat.value}</p>
              </div>
              <div className={`p-3 rounded-xl ${stat.color}`}>
                <stat.icon className="w-6 h-6" aria-hidden="true" />
              </div>
            </div>
          </NavLink>
        ))}
      </div>

      {/* Recent Activity */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Recent Activity</h2>
          <NavLink to="/escalations" className="text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400">
            View all
          </NavLink>
        </div>

        {recentActivity.length === 0 ? (
          <div className="text-center py-8 text-gray-500 dark:text-gray-400">
            <Clock className="w-12 h-12 mx-auto mb-3 text-gray-300 dark:text-gray-600" />
            <p>No recent activity</p>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {recentActivity.slice(0, 5).map((activity) => (
                  <tr key={activity.id}>
                    <td className="flex items-center gap-2">
                      {getActivityIcon(activity.type)}
                      <span className="capitalize">{activity.type}</span>
                    </td>
                    <td className="max-w-xs truncate">{activity.title}</td>
                    <td>{getStatusBadge(activity.status)}</td>
                    <td className="text-gray-500 dark:text-gray-400">
                      {new Date(activity.createdAt).toLocaleDateString()}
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