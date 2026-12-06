import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import Home from './pages/Home';
import { Login, Register } from './pages/Auth';
import Tournaments, { TournamentNew } from './pages/Tournaments';
import TournamentPage from './pages/TournamentPage';
import MatchPage from './pages/MatchPage';
import Teams, { TeamNew, TeamPage } from './pages/Teams';
import { Leaderboards, Me, Notifications, Search, UserPage } from './pages/Misc';
import Reports from './pages/Reports';
import type { ReactNode } from 'react';

function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
            <Route path="tournaments" element={<Tournaments />} />
            <Route path="tournaments/new" element={<RequireAuth><TournamentNew /></RequireAuth>} />
            <Route path="tournaments/:slug" element={<TournamentPage />} />
            <Route path="matches/:id" element={<MatchPage />} />
            <Route path="teams" element={<Teams />} />
            <Route path="teams/new" element={<RequireAuth><TeamNew /></RequireAuth>} />
            <Route path="teams/:slug" element={<TeamPage />} />
            <Route path="leaderboards" element={<Leaderboards />} />
            <Route path="search" element={<Search />} />
            <Route path="u/:username" element={<UserPage />} />
            <Route path="me" element={<RequireAuth><Me /></RequireAuth>} />
            <Route path="notifications" element={<RequireAuth><Notifications /></RequireAuth>} />
            <Route path="reports" element={<RequireAuth admin><Reports /></RequireAuth>} />
            <Route path="*" element={<p>Puslapis nerastas.</p>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
