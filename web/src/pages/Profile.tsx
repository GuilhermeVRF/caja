import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ProfileInput } from "../api";
import { InstallButton } from "../components/InstallButton";
import { ProfileForm } from "../components/ProfileForm";
import { ErrorBox, Loading, useToast } from "../components/ui";
import { int } from "../format";

export function ProfilePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });

  if (profile.isPending) return <Loading />;
  if (profile.error) return <ErrorBox error={profile.error} />;

  const { targets, ...input } = profile.data;

  const save = async (data: ProfileInput) => {
    const saved = await api.saveProfile(data);
    queryClient.setQueryData(["profile"], saved);
    queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "profile" && query.queryKey[0] !== "me" });
    toast("Perfil atualizado. Metas recalculadas.");
  };

  const logout = async () => {
    await api.logout();
    queryClient.clear();
    window.location.assign("/");
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Perfil</p>
          <h1>{input.name}</h1>
        </div>
        <div className="row">
          <InstallButton />
          <button className="btn ghost small" onClick={logout}>
            Sair
          </button>
        </div>
      </div>

      <section className="card stack">
        <h2>Suas metas diárias</h2>
        <div className="macro-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
          <Target label="Calorias" value={`${int(targets.kcal.target)} kcal`} range={`${int(targets.kcal.min)}–${int(targets.kcal.max)}`} />
          <Target label="Proteína" value={`${targets.protein_g.target} g`} range={`${targets.protein_g.min}–${targets.protein_g.max} g`} />
          <Target label="Carboidrato" value={`${targets.carbs_g.target} g`} range={`${targets.carbs_g.min}–${targets.carbs_g.max} g`} />
          <Target label="Gordura" value={`${targets.fat_g.target} g`} range={`${targets.fat_g.min}–${targets.fat_g.max} g`} />
        </div>
        <p className="muted small">
          Basal {int(targets.bmr)} kcal · gasto total {int(targets.tdee)} kcal (Mifflin-St Jeor). Estimativas: não substituem
          um nutricionista.
        </p>
      </section>

      <ProfileForm key={JSON.stringify(input)} initial={input} submitLabel="Salvar perfil" onSubmit={save} />
    </div>
  );
}

function Target({ label, value, range }: { label: string; value: string; range: string }) {
  return (
    <div className="macro">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      <span className="muted small">{range}</span>
    </div>
  );
}
