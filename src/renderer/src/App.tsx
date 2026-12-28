import { Mascot } from './components/Mascot';
import { Sidebar } from './components/Shell';
import { Toasts } from './components/Toasts';
import { ActivityPage } from './features/ActivityPage';
import { ApplicationsPage } from './features/ApplicationsPage';
import { MatchesPage } from './features/MatchesPage';
import { Onboarding } from './features/Onboarding';
import { PreferencesPage } from './features/PreferencesPage';
import { ResumePage } from './features/ResumePage';
import { ReviewPage } from './features/ReviewPage';
import { SettingsPage } from './features/SettingsPage';
import { useApp, type Route } from './lib/store';
import { useThemeSync } from './lib/theme';

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'matches':
      return <MatchesPage id={route.id} />;
    case 'applications':
      return <ApplicationsPage />;
    case 'review':
      return <ReviewPage key={route.id} id={route.id} />;
    case 'activity':
      return <ActivityPage />;
    case 'resume':
      return <ResumePage />;
    case 'preferences':
      return <PreferencesPage />;
    case 'settings':
      return <SettingsPage />;
  }
}

export function App() {
  useThemeSync();
  const ready = useApp((s) => s.ready);
  const onboarded = useApp((s) => s.snapshot?.onboarded);
  const route = useApp((s) => s.route);
  if (!ready) {
    return (
      <div className="drag flex h-full items-center justify-center">
        <Mascot mood="thinking" size={110} />
      </div>
    );
  }
  return (
    <div className="flex h-full">
      {onboarded ? (
        <>
          <Sidebar />
          <main className="flex min-w-0 flex-1 flex-col">
            <Page route={route} />
          </main>
        </>
      ) : (
        <Onboarding />
      )}
      <Toasts />
    </div>
  );
}
