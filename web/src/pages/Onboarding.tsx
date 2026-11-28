import { useQueryClient } from "@tanstack/react-query";
import { api, type User } from "../api";
import { EMPTY_PROFILE, ProfileForm } from "../components/ProfileForm";

export function OnboardingPage() {
  const queryClient = useQueryClient();

  const save = async (profile: typeof EMPTY_PROFILE) => {
    await api.saveProfile(profile);
    queryClient.setQueryData<User>(["me"], (user) => (user ? { ...user, has_profile: true } : user));
  };

  return (
    <div className="onboarding">
      <div className="auth-logo">
        <img src="/icon-192.png" alt="" />
        <h1>Bem-vindo ao Cajá</h1>
        <p className="muted">Conte um pouco sobre você para calcularmos suas metas e montar o primeiro cardápio.</p>
      </div>
      <ProfileForm initial={EMPTY_PROFILE} submitLabel="Montar meu cardápio" onSubmit={save} />
    </div>
  );
}
