"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, clearSession, getSession, saveSession } from "@/lib/api";

type Role = "Candidato" | "Empresa" | "Administrador";

export function RouteGuard({ allowed, children }: { allowed: Role[]; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [allowedHere, setAllowedHere] = useState(false);
  const verifiedRoleRef = useRef<Role | null>(null);
  const allowedKey = allowed.join(",");

  useEffect(() => {
    const session = getSession();
    if (!session) {
      verifiedRoleRef.current = null;
      setAllowedHere(false);
      router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
      return;
    }
    let active = true;
    // Evita desmontar o layout (Sidebar/SSE) durante navegação entre rotas já autorizadas
    if (!verifiedRoleRef.current || !allowed.includes(verifiedRoleRef.current)) {
      setAllowedHere(false);
    }

    // A fonte de verdade da sessão e do perfil é o backend; o localStorage
    // conserva os dados necessários para o cliente e para a navegação.
    api.myProfile()
      .then((user) => {
        if (!active) return;
        saveSession(session.token, user);
        const role = user.tipo_perfil as Role;
        if (!allowed.includes(role)) {
          verifiedRoleRef.current = null;
          setAllowedHere(false);
          const dest =
            user.tipo_perfil === "Empresa"
              ? "/company/dashboard"
              : user.tipo_perfil === "Administrador"
              ? "/admin/dashboard"
              : "/candidate/dashboard";
          router.replace(dest);
          return;
        }
        verifiedRoleRef.current = role;
        setAllowedHere(true);
      })
      .catch((err) => {
        if (!active) return;
        // Só mantém acesso em erro de rede se a sessão já tiver sido verificada pelo backend nesta sessão
        if (verifiedRoleRef.current && allowed.includes(verifiedRoleRef.current) && err?.code === "network_error") {
          setAllowedHere(true);
          return;
        }
        verifiedRoleRef.current = null;
        clearSession();
        router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
      });

    return () => {
      active = false;
    };
  }, [allowedKey, pathname, router]);

  if (!allowedHere) return <div className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-600">A verificar sessão…</div>;
  return <>{children}</>;
}
