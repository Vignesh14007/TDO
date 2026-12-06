import React from 'react';
import { useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthPage } from './pages/AuthPage';
import { AppShell } from './components/layout/AppShell';
import { useHashRoute, type Route } from './components/layout/routes';
import { DashboardPage } from './pages/DashboardPage';
import { TasksPage } from './pages/TasksPage';
import { GoalsPage } from './pages/GoalsPage';
import { CalendarPage } from './pages/CalendarPage';
import { HistoryPage } from './pages/HistoryPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ProfilePage } from './pages/ProfilePage';

const renderPage = (route: Route) => {
  switch (route) {
    case 'today':
      return <DashboardPage />;
    case 'tasks':
      return <TasksPage />;
    case 'calendar':
      return <CalendarPage />;
    case 'goals':
      return <GoalsPage />;
    case 'history':
      return <HistoryPage />;
    case 'insights':
      return <AnalyticsPage />;
    case 'profile':
      return <ProfilePage />;
  }
};

export const AppContent: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const [route, navigate] = useHashRoute();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-day-ground" role="status" aria-label="Loading TDO">
        {/* 1s opacity pulse; static with reduced motion */}
        <span
          aria-hidden="true"
          className="font-display text-day-3xl font-semibold text-day-ink motion-safe:animate-[pulse_1s_ease-in-out_infinite]"
        >
          TDO
        </span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthPage />;
  }

  return (
    <AppShell activeRoute={route} onNavigate={navigate}>
      {renderPage(route)}
    </AppShell>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
