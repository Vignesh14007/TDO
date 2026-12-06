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

const renderPage = (route: Route, navigate: (route: string) => void) => {
  switch (route) {
    case 'today':
      return <DashboardPage onNavigate={navigate} />;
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
      <div className="min-h-screen flex items-center justify-center bg-day-ground text-day-muted text-day-sm">
        <div className="flex items-center gap-2" role="status">
          <span
            aria-hidden="true"
            className="w-4 h-4 border-2 border-day-ink border-t-transparent rounded-full animate-spin"
          />
          <span>Loading TDO</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthPage />;
  }

  return (
    <AppShell activeRoute={route} onNavigate={navigate}>
      {renderPage(route, navigate)}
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
