import { useQuery } from "@tanstack/react-query";
import { Navigate, Route, Routes } from "react-router-dom";
import { api, ApiError } from "./api";
import { Chat } from "./components/Chat";
import { Layout } from "./components/Layout";
import { ErrorBox, Loading } from "./components/ui";
import { AuthPage } from "./pages/Auth";
import { OnboardingPage } from "./pages/Onboarding";
import { ProfilePage } from "./pages/Profile";
import { ShoppingPage } from "./pages/Shopping";
import { TodayPage } from "./pages/Today";
import { VaPage } from "./pages/Va";
import { WeekPage } from "./pages/Week";

export function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });

  if (me.isPending) return <Loading />;

  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) return <AuthPage />;
    return (
      <div className="onboarding">
        <ErrorBox error={me.error} />
      </div>
    );
  }

  if (!me.data.has_profile) return <OnboardingPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<TodayPage />} />
        <Route path="semana" element={<WeekPage />} />
        <Route path="compras" element={<ShoppingPage />} />
        <Route path="va" element={<VaPage />} />
        <Route path="assistente" element={<Chat variant="page" />} />
        <Route path="perfil" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
