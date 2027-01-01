import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, RouteObject, useLocation, useNavigate, useNavigationType, useRoutes } from 'react-router-dom';
import { immersiveResumePath } from '@/features/learning/immersive/storage';
import { t } from '@/shared/lib/i18n';
import { useUiStore } from '@/shared/store';

import { AppShell } from '@/app/layout/AppShell';

// Routes are lazy-loaded so each page lands in its own chunk. AppShell
// wraps every page; it owns the topbar, sidebar, SSE connection, and
// the terminal drawer.
const LearningCalendar = lazy(() => import('@/features/projects/components/LearningCalendar').then(m => ({ default: m.LearningCalendar })));
const HomePage = lazy(() => import('@/features/projects/HomePage').then((m) => ({ default: m.HomePage })));
const ProjectPage = lazy(() => import('@/features/projects/ProjectPage').then((m) => ({ default: m.ProjectPage })));
const PreferencesPage = lazy(() => import('@/features/preferences/PreferencesPage').then((m) => ({ default: m.PreferencesPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const LoginPage = lazy(() => import('@/features/cloud-account/LoginPage').then((m) => ({ default: m.LoginPage })));


const CollectionPage=lazy(()=>import('@/features/treasures').then(m=>({default:m.CollectionPage})));
const TreasureDisplay=lazy(()=>import('@/features/treasures').then(m=>({default:m.TreasureDisplay})));
const TreasureFAQ=lazy(()=>import('@/features/treasures').then(m=>({default:m.TreasureFAQ})));

function PageFallback() {
  return <div style={{ padding: 24, color: 'var(--muted)' }}>{t('加载中…')}</div>;
}

function withShell(el: React.ReactNode) {
  return (
    <Suspense fallback={<PageFallback />}>{el}</Suspense>
  );
}

export const routes: RouteObject[] = [
  {
    path: '/login',
    element: withShell(<LoginPage />),
  },
  {
    path: '/',
    element: <AppShell />,
    children: [
      {
        index: true,
        element: withShell(<HomePage />),
      },
      {
        path: 'project/:id/:zone?',
        element: withShell(<ProjectPage />),
      },
      { path: 'learning-calendar', element: withShell(<LearningCalendar />) },
      {path:'collection',element:withShell(<CollectionPage/>)},
      {path:'collection/faq',element:withShell(<TreasureFAQ/>)},
      {path:'collection/:itemId',element:withShell(<TreasureDisplay/>)},
      { path: 'usage', element: <Navigate to="/settings?section=account" replace /> },
      {
        path: 'preferences',
        element: withShell(<PreferencesPage />),
      },
      {
        path: 'memory',
        element: <Navigate to="/preferences" replace />,
      },
      {
        path: 'settings',
        element: withShell(<SettingsPage />),
      },
      {
        path: 'models',
        element: <Navigate to="/settings" replace />,
      },
      {
        path: '*',
        element: <Navigate to="/" replace />,
      },
    ],
  },
];

// AppRoutes — helper component so App.tsx stays boring. useRoutes needs
// to be called from inside a <BrowserRouter>, which is mounted in main.
export function AppRoutes() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const immersive = useUiStore(state => state.immersiveActive);
  const last = useRef(location);
  const initial = useRef(true);
  useEffect(() => {
    const resume = () => {
      const path = immersiveResumePath();
      if (path && location.pathname !== path) navigate(path, { replace: true });
    };
    if (initial.current) {
      initial.current = false;
      resume();
    }
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, [location.pathname, navigate]);
  // Keep the teacher mounted even when history buttons or a programmatic
  // navigation bypass the link guard. Preserve the previous history on Back.
  const blocked = immersive && location.pathname !== last.current.pathname;
  useLayoutEffect(() => {
    if (blocked) {
      const { pathname, search, hash, state } = last.current;
      navigate({ pathname, search, hash }, { state, replace: navigationType !== 'POP' });
    } else {
      last.current = location;
    }
  }, [blocked, location, navigate, navigationType]);
  return useRoutes(routes, blocked ? last.current : location);
}
