import { useEffect, useState } from "react";
import { api, setToken } from "../api";
import { Responsable } from "../types";
import { Icon } from "../ui";
import { TemaMenu } from "../tema/TemaMenu";
import { ServidorConfig } from "../components/ServidorConfig";

// Saludo según la hora del equipo.
function saludo(h: number): string {
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

// Mosaico de lo que hace Maestros (sin inventar códigos de formulario).
const MODULOS: { org: string; sigla: string; color: string; txt: string }[] = [
  { org: "Maestros", sigla: "CLI", color: "navy", txt: "Clientes" },
  { org: "Maestros", sigla: "RESP", color: "azul", txt: "Responsables" },
  { org: "Seguridad", sigla: "CLAVES", color: "oro", txt: "Claves de portales" },
  { org: "Calendario", sigla: "OBLIG", color: "verde", txt: "Calendario de Obligaciones" },
];

type Estado = "ok" | "lento" | "caido" | "esperando";
const ETQ: Record<Estado, string> = { ok: "Disponible", lento: "Lento", caido: "Sin respuesta", esperando: "Verificando…" };

function Conexion({ nombre, estado, txt, onCfg }: { nombre: string; estado: Estado; txt?: string; onCfg?: () => void }) {
  return (
    <div className={"lg-cx " + estado}>
      <span className="lg-cx-dot" />
      <span className="lg-cx-n">{nombre}</span>
      <span className="lg-cx-e">{txt ?? ETQ[estado]}</span>
      {onCfg && <button type="button" className="lg-cx-cfg" title="Cambiar servidor" onClick={onCfg}><Icon name="gear" size={13} /></button>}
    </div>
  );
}

export function Login({ onOk }: { onOk: (u: Responsable) => void }) {
  const [usuarios, setUsuarios] = useState<{ usuario: string; nombre: string }[]>([]);
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [cfgServidor, setCfgServidor] = useState(false);
  const [ahora, setAhora] = useState(() => new Date());
  const [srv, setSrv] = useState<{ ok: boolean; version: string } | null>(null);

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Motivo del cierre de sesión (otro equipo o un admin), si llegamos así al login.
  useEffect(() => {
    try {
      const m = sessionStorage.getItem("maestros_logout_msg");
      if (m) { setErr(m); sessionStorage.removeItem("maestros_logout_msg"); }
    } catch { /* ignore */ }
  }, []);

  // Estado del servidor de datos + versión (rutas públicas: funcionan antes de ingresar).
  const cargarEstado = () => {
    Promise.all([
      api.get("/servidor").catch(() => null),
      api.get("/health").catch(() => null),
    ]).then(([i, h]: any[]) => setSrv({ ok: !!i && !!i.conectado, version: h?.version ?? "" }));
  };
  useEffect(() => { cargarEstado(); }, []);

  // Lista de responsables internos activos para el desplegable.
  useEffect(() => {
    api.get("/auth/usuarios")
      .then((us: { usuario: string; nombre: string }[]) => {
        setUsuarios(us);
        if (us.length) setUsuario((p) => p || us[0].usuario);
      })
      .catch(() => setUsuarios([]));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      const r = await api.post("/auth/login", { usuario: usuario.trim(), password });
      setToken(r.token);
      const me = await api.get("/auth/me");
      onOk(me);
    } catch (ex: any) { setErr(ex.message || "No se pudo iniciar sesión"); }
    finally { setLoading(false); }
  };

  const dia = ahora.toLocaleDateString("es-CO", { weekday: "long" });
  const fecha = ahora.toLocaleDateString("es-CO", { day: "numeric", month: "long" });
  const hora = ahora.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

  return (
    <div className="lg-wrap">
      <div className="lg-card">
        <section className="lg-hero">
          <img src="/assets/login-hero.jpg" alt="" className="lg-hero-img" />
          <div className="lg-hero-velo" />
          <div className="lg-hero-in">
            <img src="/assets/logo-blanco-t.png" alt="Cardona &amp; co." className="lg-hero-logo" />
            <div className="lg-hero-txt">
              <div className="lg-kick">Fuente única de la firma</div>
              <h1>Clientes y responsables, en un solo lugar.</h1>
            </div>
            <div className="lg-mods">
              {MODULOS.map((m) => (
                <div key={m.sigla} className="lg-mod">
                  <div className="lg-mod-h">{m.org}<span className={"lg-sig " + m.color}>{m.sigla}</span></div>
                  <b>{m.txt}</b>
                </div>
              ))}
            </div>
            <div className="lg-excl">Uso exclusivo de Cardona &amp; Cardona Consultores S.A.S.</div>
          </div>
        </section>

        <section className="lg-panel">
          <img src="/assets/logo-icono-t.png" alt="" aria-hidden="true" className="lg-agua" />
          <div className="lg-app">
            <span className="lg-app-ic"><img src="/assets/logo-icono-t.png" alt="" /></span>
            <span><b>Maestros</b><span>Cardona Apps</span></span>
            <TemaMenu className="lg-tema" />
          </div>

          <div className="lg-fecha">
            <span className="lg-dia">{dia}</span>
            <span className="lg-dd">{fecha}</span>
            <span className="lg-sal">{saludo(ahora.getHours())} · {hora}</span>
          </div>

          <form className="lg-form" onSubmit={submit} autoComplete="off">
            <div className="lg-fld">
              <label htmlFor="lg-user">Usuario</label>
              <div className="lg-inp">
                <Icon name="user" size={17} />
                {usuarios.length > 0 ? (
                  <select id="lg-user" className="inp" value={usuario} onChange={(e) => setUsuario(e.target.value)}>
                    {usuarios.map((u) => <option key={u.usuario} value={u.usuario}>{u.nombre}</option>)}
                  </select>
                ) : (
                  <input id="lg-user" className="inp" value={usuario} onChange={(e) => setUsuario(e.target.value)}
                         placeholder="Tu usuario" autoFocus />
                )}
              </div>
            </div>
            <div className="lg-fld">
              <label htmlFor="lg-pw">Clave</label>
              <div className="lg-inp">
                <Icon name="lock" size={17} />
                <input id="lg-pw" className="inp" type={showPw ? "text" : "password"} value={password}
                       onChange={(e) => setPassword(e.target.value)} name="clave-acceso"
                       autoComplete="new-password" autoFocus={usuarios.length > 0} />
                <button type="button" className={"lg-eye" + (showPw ? " on" : "")} onClick={() => setShowPw(!showPw)}
                        title={showPw ? "Ocultar clave" : "Ver clave"} aria-label="Ver clave">
                  <Icon name="eye" size={17} />
                </button>
              </div>
            </div>

            {err && <div className="lg-err">{err}</div>}

            <button className="lg-btn" type="submit" disabled={loading}>
              {loading ? "Ingresando…" : "Ingresar"} <Icon name="arrow-right" size={17} />
            </button>
          </form>

          <div className="lg-cxs">
            <b className="lg-cxs-t">Conexiones</b>
            <Conexion nombre="Servidor de la firma" estado={!srv ? "esperando" : srv.ok ? "ok" : "caido"}
                      txt={!srv ? undefined : srv.ok ? "Conectado" : "Sin conexión"} onCfg={() => setCfgServidor(true)} />
            <Conexion nombre={`Versión ${srv?.version ?? ""}`} estado={!srv ? "esperando" : "ok"}
                      txt={!srv ? undefined : "Al día"} />
          </div>
        </section>
      </div>
      {cfgServidor && <ServidorConfig variant="modal" onClose={() => { setCfgServidor(false); cargarEstado(); }} />}
    </div>
  );
}
