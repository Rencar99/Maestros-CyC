import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useActiveReload } from "../useActiveReload";
import { CatItem, Cliente, ClienteClave, ClienteListItem, MunicipioIca, Obligacion, Responsable, Servicio } from "../types";
import { ClaveCell, copiar, fmtMiles, fmtTel, Icon, money, pesos, soloDig, Toggle, useConfirm, useToast } from "../ui";
import { Column, DataGrid } from "../components/DataGrid";
import { CiiuCombo } from "../components/CiiuCombo";
import { MunicipioCombo } from "../components/MunicipioCombo";
import { RespCombo } from "../components/RespCombo";
import { FirmaCombo } from "../components/FirmaCombo";
import { useReveladas } from "../useReveladas";
import { useGridMenu } from "../components/useGridMenu";
import { ContextMenu, type MenuItem } from "../components/ContextMenu";
import { pickFile, pickFolder } from "../lib/nativePicker";
import { CatSelect } from "../components/CatSelect";
import { CodeSelect } from "../components/CodeSelect";
import { Modal } from "../components/Modal";
import { FirmaUploader } from "../components/FirmaUploader";

interface ObligTipo { id: number; codigo: string; descripcion: string; ente: string; criterio: string; periodicidad: string; origen: string; disparador: string; activo: boolean; tam_intervalo: number; paso_dias_habiles: number; }
import { CRIT_TXT as OBL_CRIT_TXT, DISP_TXT as OBL_DISP_TXT } from "../catalogos-labels";

/** Período "AAAA-MM" del mes actual (para nuevas filas de servicio). */
const periodoHoy = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Suma k meses a un período "AAAA-MM" y devuelve el resultado "AAAA-MM". */
const addMeses = (p: string, k: number): string => {
  const [y, m] = (p || "").split("-").map(Number);
  if (!y || !m) return p;
  const idx = y * 12 + (m - 1) + k;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
};

/** Diálogo (arrastrable) para replicar un cobro a N períodos consecutivos. */
function ReplicarModal({ base, onOk, onClose }: {
  base: string; onOk: (n: number) => void; onClose: () => void;
}) {
  const [txt, setTxt] = useState("3");
  const n = Math.max(1, Math.min(60, parseInt(txt, 10) || 0));
  const periodos = base ? Array.from({ length: n }, (_, k) => addMeses(base, k)) : [];
  return (
    <Modal title="Replicar cobro" sub={base ? `Desde ${base}` : "Sin período base"} icon="copy" size="md"
      onClose={onClose}
      onSave={() => onOk(n)} canSave={!!base && !!n} saveLabel={`Crear ${n} período${n === 1 ? "" : "s"}`} saveIcon="check"
      avisoTone={base ? "info" : "warn"}
      aviso={!base ? "Este cobro no tiene período base."
        : periodos.length ? `Se crearán ${n} período(s): ${periodos[0]} → ${periodos[periodos.length - 1]} · se copia rol, forma, valor, vendedor y % comisión; los que ya existan se omiten.`
        : "Indica cuántos períodos crear."}>
      <div style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 4, maxWidth: 220 }}>
          <span className="hint">¿Cuántos períodos?</span>
          <input type="number" min={1} max={60} value={txt} autoFocus
            onChange={(e) => setTxt(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && base && n) onOk(n); }} />
        </label>
        {!!periodos.length && (
          <div className="hint" style={{ lineHeight: 1.8 }}>
            {periodos.map((p) => <span key={p} className="pill" style={{ marginRight: 6 }}>{p}</span>)}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Diálogo (arrastrable) para crear un cobro. Los cobros no se editan: se crean aquí,
 *  se replican o se eliminan desde la grilla. */
function NuevoServicioModal({ roles, setRoles, onOk, onClose }: {
  roles: CatItem[];
  setRoles: (fn: (p: CatItem[]) => CatItem[]) => void;
  onOk: (s: Servicio) => void;
  onClose: () => void;
}) {
  const [rol, setRol] = useState<number | null>(roles[0]?.id ?? null);
  const [forma, setForma] = useState("Fa");
  const [formas, setFormas] = useState<{ codigo: string; descripcion: string }[]>([]);
  useEffect(() => { api.get("/catalogos/forma-cobro").then(setFormas).catch(() => {}); }, []);
  const [periodo, setPeriodo] = useState(periodoHoy());
  const [valor, setValor] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [pct, setPct] = useState("");
  const [descripcion, setDescripcion] = useState("");   // texto libre del servicio (se guarda en `nota`)
  const periodoOk = /^\d{4}-\d{2}$/.test(periodo.trim());
  const puede = !!rol && periodoOk;
  const crear = () => {
    if (!puede) return;
    onOk({
      rol_servicio_id: rol, forma_facturacion: forma, periodo: periodo.trim(),
      valor_servicio: valor.replace(/\D/g, "") || null, vendedor,
      pct_comision: pct.trim() || null, nota: descripcion.trim(), archivo_propuesta: "",
      ruta_trabajo: "", facturacion_id: null,
    });
  };
  return (
    <Modal title="Nuevo cobro" sub="Se agrega a los servicios contratados" icon="plus" size="md" onClose={onClose}
      onSave={crear} canSave={puede} saveLabel="Crear cobro" saveIcon="check"
      avisoTone={!periodoOk ? "warn" : "info"}
      aviso={!periodoOk ? "El período debe tener formato AAAA-MM." : `Cobro ${forma} para el período ${periodo}${valor ? ` · $ ${fmtMiles(valor)}` : ""}`}>
      <div style={{ display: "grid", gap: 12 }}>
        <div className="f"><label>Rol del servicio</label>
          <CatSelect path="rol-servicio" items={roles} onItems={(n) => setRoles((p) => [...p, n])}
            value={rol} onChange={(v) => setRol(v as number | null)} />
        </div>
        <div className="f"><label>Descripción</label>
          <textarea value={descripcion} rows={2} style={{ resize: "vertical" }}
            placeholder="Detalle del servicio…" onChange={(e) => setDescripcion(e.target.value)} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div className="f"><label>Forma de Cobro</label>
            <CodeSelect path="forma-cobro" items={formas} onItems={(n) => setFormas((p) => [...p, n])}
              value={forma} onChange={setForma} />
          </div>
          <div className="f"><label>Periodo</label>
            <input value={periodo} placeholder="2026-08" maxLength={7} onChange={(e) => setPeriodo(e.target.value.trim())} />
            {!periodoOk && <small style={{ color: "var(--err)", marginTop: 2 }}>Formato AAAA-MM</small>}
          </div>
        </div>
        <div className="f"><label>Valor</label>
          <input style={{ textAlign: "right" }} value={fmtMiles(valor)} onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12 }}>
          <div className="f"><label>Vendedor</label>
            <input value={vendedor} onChange={(e) => setVendedor(e.target.value)} />
          </div>
          <div className="f"><label>% Comisión</label>
            <input style={{ textAlign: "right" }} value={pct} onChange={(e) => setPct(e.target.value.trim())} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Diálogo (arrastrable) para crear/editar una credencial de portal. La clave se
 *  cifra en el servidor; al editar, dejar la clave vacía conserva la actual. */
function ClaveModal({ portales, setPortales, clave, getClave, onOk, onClose }: {
  portales: CatItem[];
  setPortales: (fn: (p: CatItem[]) => CatItem[]) => void;
  clave: ClienteClave | null;
  getClave?: () => Promise<string>;   // trae la clave actual (para editarla directo)
  onOk: (payload: { portal_id: number | null; usuario: string; comentario: string; url: string; odbc_nombre: string; odbc_dbf: string; odbc_ip: string; clave: string }) => void;
  onClose: () => void;
}) {
  const [portalId, setPortalId] = useState<number | null>(clave?.portal_id ?? (portales[0]?.id ?? null));
  const [usuario, setUsuario] = useState(clave?.usuario || "");
  const [comentario, setComentario] = useState(clave?.comentario || "");
  const [url, setUrl] = useState(clave?.url || "");
  const [odbcNombre, setOdbcNombre] = useState(clave?.odbc_nombre || "");
  const [odbcDbf, setOdbcDbf] = useState(clave?.odbc_dbf || "");
  const [odbcIp, setOdbcIp] = useState(clave?.odbc_ip || "");
  const [pass, setPass] = useState("");
  const [ver, setVer] = useState(false);
  const editando = !!clave;
  // ¿El portal seleccionado es ODBC? → se muestran los campos propios (nombre, DBF, IP).
  const esOdbc = (portales.find((p) => p.id === portalId)?.descripcion || "").toLowerCase().includes("odbc");
  // Al editar, precargamos la clave actual para poder modificarla sin retecla.
  useEffect(() => { if (getClave) getClave().then((v) => setPass(v || "")).catch(() => {}); }, []); // eslint-disable-line
  return (
    <Modal title={editando ? "Editar clave" : "Nueva clave"} icon="lock" size="md" onClose={onClose}
      onSave={() => onOk({ portal_id: portalId, usuario: usuario.trim(), comentario: comentario.trim(), url: url.trim(), odbc_nombre: odbcNombre.trim(), odbc_dbf: odbcDbf.trim(), odbc_ip: odbcIp.trim(), clave: pass })}
      saveLabel={editando ? "Guardar" : "Crear"} saveIcon={editando ? "save" : "check"}
      aviso={editando ? "La clave se guarda cifrada · dejarla vacía conserva la actual." : "La clave se guarda cifrada en el servidor."}>
      <div style={{ display: "grid", gap: 12 }}>
        <div className="f"><label>Portal</label>
          <CatSelect path="portal" items={portales} onItems={(n) => setPortales((p) => [...p, n])}
            value={portalId} onChange={(v) => setPortalId(v as number | null)} placeholder="— Portal —" />
        </div>
        {esOdbc
          ? <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="f"><label>Nombre ODBC</label><input value={odbcNombre} autoComplete="off" placeholder="nombre del DSN" onChange={(e) => setOdbcNombre(e.target.value)} /></div>
              <div className="f"><label>Dirección IP</label><input value={odbcIp} autoComplete="off" placeholder="192.168.x.x" onChange={(e) => setOdbcIp(e.target.value)} /></div>
              <div className="f" style={{ gridColumn: "span 2" }}><label>DBF</label><input value={odbcDbf} autoComplete="off" placeholder="ruta / archivo .dbf" onChange={(e) => setOdbcDbf(e.target.value)} /></div>
            </div>
          : <div className="f"><label>URL</label>
              <input value={url} autoComplete="off" placeholder="https://…" onChange={(e) => setUrl(e.target.value)} />
            </div>}
        <div className="f"><label>Usuario</label>
          <input value={usuario} autoComplete="off" onChange={(e) => setUsuario(e.target.value)} />
        </div>
        <div className="f"><label>Clave {editando && <span className="hint" style={{ fontWeight: 400 }}>(vacío = no cambiar)</span>}</label>
          <div className="pw-wrap">
            <input style={{ paddingRight: 34 }} type={ver ? "text" : "password"} value={pass} autoComplete="new-password"
              placeholder={editando ? "•••••• (sin cambios)" : ""} onChange={(e) => setPass(e.target.value)} />
            <button type="button" className="pw-eye" onClick={() => setVer((v) => !v)} title={ver ? "Ocultar" : "Ver"}><Icon name={ver ? "eye-off" : "eye"} size={15} /></button>
          </div>
        </div>
        <div className="f"><label>Comentario</label>
          <input value={comentario} placeholder="host, etiqueta, nota…" onChange={(e) => setComentario(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

/** Modal de solo consulta de las claves de un cliente desde la grilla (Admin/Super).
 *  Reutiliza los endpoints de claves; muestra •••• con "ver" y "copiar". */
function ClavesClienteModal({ cliente, onClose }: { cliente: ClienteListItem; onClose: () => void }) {
  const toast = useToast();
  const [claves, setClaves] = useState<ClienteClave[]>([]);
  const { reveladas, toggle: revelar } = useReveladas((id) => `/clientes/${cliente.id}/claves/${id}/revelar`, toast);
  useEffect(() => { api.get(`/clientes/${cliente.id}/claves`).then(setClaves).catch((e: any) => toast(e.message, true)); }, []); // eslint-disable-line
  const cols: Column<ClienteClave>[] = [
    { key: "portal", label: "Portal", sortable: true, filterable: true, minWidth: "150px", value: (k) => k.portal || "" },
    { key: "usuario", label: "Usuario", sortable: true, minWidth: "150px", value: (k) => k.usuario || "" },
    {
      key: "clave", label: "Clave", minWidth: "210px", value: () => "",
      render: (k) => <ClaveCell revealed={reveladas[k.id]} tiene_clave={k.tiene_clave}
        onToggle={() => revelar(k.id)} onCopy={(t) => copiar(t, toast)} />,
    },
    { key: "comentario", label: "Comentario", sortable: true, filterable: true, minWidth: "170px", value: (k) => k.comentario || "" },
  ];
  return (
    <Modal title={`Claves — ${cliente.nombre}`} sub={cliente.num_id} icon="lock" size="md" onClose={onClose}
      aviso={`${claves.length} credencial(es) registrada(s)`}>
      <DataGrid columns={cols} rows={claves} getKey={(k) => k.id} label="Claves del cliente"
        emptyLabel="Este cliente no tiene claves registradas." scrollClass="claves-modal-scroll" />
    </Modal>
  );
}

/** Modal compacto "Claves DIAN" (desde el clic derecho): NIT, documento del
 *  representante legal (usuario de acceso a la DIAN en jurídicas) y la clave del
 *  portal cuyo comentario contiene "Revisor Fiscal". Solo Admin/Super. */
function ClavesDianModal({ cliente, onClose }: { cliente: ClienteListItem; onClose: () => void }) {
  const toast = useToast();
  const [rl, setRl] = useState<{ nit: string; rl_num_id: string; rl_nombre: string; tiene_password: boolean } | null>(null);
  const [claves, setClaves] = useState<ClienteClave[]>([]);
  const [cargando, setCargando] = useState(true);
  const [dianPass, setDianPass] = useState<string | undefined>(undefined);   // clave del portal DIAN revelada
  const { reveladas, toggle: revelarRf } = useReveladas((id) => `/clientes/${cliente.id}/claves/${id}/revelar`, toast);
  useEffect(() => {
    Promise.all([
      api.get(`/clientes/${cliente.id}/rl`).then(setRl).catch((e: any) => toast(e.message, true)),
      api.get(`/clientes/${cliente.id}/claves`).then(setClaves).catch((e: any) => toast(e.message, true)),
    ]).finally(() => setCargando(false));
  }, []); // eslint-disable-line
  // Clave del portal DIAN (cifrada en Cliente.password_enc): su reveal devuelve {password},
  // distinto a las claves de portal ({clave}), por eso no usa useReveladas.
  const revelarDian = async () => {
    if (dianPass !== undefined) { setDianPass(undefined); return; }
    try { const r: any = await api.get(`/clientes/${cliente.id}/password`); setDianPass(r.password || ""); }
    catch (e: any) { toast(e.message, true); }
  };
  const rf = claves.find((k) => (k.comentario || "").toLowerCase().includes("revisor fiscal"));
  const cp = (txt: string) => <button className="drf-cp" title="Copiar" onClick={() => copiar(txt, toast)}><Icon name="copy" size={13} /></button>;
  return (
    <Modal title={`Claves DIAN — ${cliente.nombre}`} sub={cliente.num_id} icon="landmark" size="md" onClose={onClose}>
      <div className="dian-rf">
        <div className="drf-row">
          <span className="drf-k">Id (NIT)</span>
          <span className="drf-v">{cliente.num_id} {cp(cliente.num_id)}</span>
        </div>

        <div className="drf-sec">Acceso · Representante Legal</div>
        <div className="drf-row">
          <span className="drf-k">Documento del RL</span>
          <span className="drf-v">
            {rl?.rl_num_id
              ? <>{rl.rl_num_id} {cp(rl.rl_num_id)}{rl.rl_nombre && <em className="drf-sub">{rl.rl_nombre}</em>}</>
              : <span className="hint">— sin representante legal registrado</span>}
          </span>
        </div>
        <div className="drf-row">
          <span className="drf-k">Clave del portal</span>
          <span className="drf-v">
            {rl?.tiene_password
              ? <ClaveCell revealed={dianPass} tiene_clave={true} onToggle={revelarDian} onCopy={(t) => copiar(t, toast)} />
              : <span className="hint">{cargando ? "Cargando…" : "— sin clave del portal DIAN"}</span>}
          </span>
        </div>

        <div className="drf-sec">Acceso · Revisor Fiscal</div>
        {rf ? <>
          <div className="drf-row">
            <span className="drf-k">Usuario</span>
            <span className="drf-v">{rf.usuario || "—"} {rf.usuario && cp(rf.usuario)}</span>
          </div>
          <div className="drf-row">
            <span className="drf-k">Clave del portal</span>
            <span className="drf-v"><ClaveCell revealed={reveladas[rf.id]} tiene_clave={rf.tiene_clave}
              onToggle={() => revelarRf(rf.id)} onCopy={(t) => copiar(t, toast)} /></span>
          </div>
        </> : (
          <div className="drf-row"><span className="drf-v">
            <span className="hint">{cargando ? "Cargando…" : 'Sin credencial con comentario "Revisor Fiscal".'}</span>
          </span></div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------- Archivos del cliente (OneDrive por Graph)
type ArxCarpeta = { id: number; tipo: string; nombre: string; drive_id: string; item_id: string; actualizado_por?: string };
type ArxNodo = { name: string; drive_id: string; item_id: string; es_carpeta: boolean; size: number; download_url?: string };
const ARX_TIPO: Record<string, string> = { trabajo: "Trabajo", facturas_venta: "Facturas de venta" };
const arxTipo = (t: string) => ARX_TIPO[t] || t;
const arxSize = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

function ArchivosClienteModal({ cliente, puede, onClose }: { cliente: ClienteListItem; puede: (c: string) => boolean; onClose: () => void }) {
  const toast = useToast();
  const [carpetas, setCarpetas] = useState<ArxCarpeta[] | null>(null);
  const [sel, setSel] = useState<ArxCarpeta | null>(null);
  const [stack, setStack] = useState<{ item_id: string; name: string }[]>([]);
  const [cont, setCont] = useState<{ carpetas: ArxNodo[]; archivos: ArxNodo[] } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [vinc, setVinc] = useState(false);
  const [enlace, setEnlace] = useState("");
  const [tipo, setTipo] = useState("trabajo");
  const [guardando, setGuardando] = useState(false);
  const puedeEditar = puede("clientes.editar");

  const listar = async (c: ArxCarpeta, stk: { item_id: string; name: string }[]) => {
    setCargando(true);
    const iid = stk.length ? stk[stk.length - 1].item_id : "";
    try { setCont(await api.get(`/clientes/${cliente.id}/archivos?carpeta_id=${c.id}&item_id=${encodeURIComponent(iid)}`)); }
    catch (e: any) { toast(e.message, true); setCont({ carpetas: [], archivos: [] }); }
    finally { setCargando(false); }
  };
  const elegir = (c: ArxCarpeta) => { setSel(c); const stk = [{ item_id: "", name: c.nombre }]; setStack(stk); listar(c, stk); };
  const cargarCarpetas = async (autoSel = true) => {
    try {
      const cs: ArxCarpeta[] = await api.get(`/clientes/${cliente.id}/carpetas`);
      setCarpetas(cs);
      if (autoSel && cs.length) elegir(cs.find((c) => c.tipo === "trabajo") || cs[0]);
      else if (!cs.length) { setSel(null); setCont(null); setStack([]); }
    } catch (e: any) { toast(e.message, true); setCarpetas([]); }
  };
  useEffect(() => { cargarCarpetas(); }, []); // eslint-disable-line

  const entrar = (n: ArxNodo) => { if (!sel) return; const stk = [...stack, { item_id: n.item_id, name: n.name }]; setStack(stk); listar(sel, stk); };
  const irA = (idx: number) => { if (!sel) return; const stk = stack.slice(0, idx + 1); setStack(stk); listar(sel, stk); };
  const abrir = (n: ArxNodo) => api.openPdf(`/clientes/${cliente.id}/archivos/abrir?drive_id=${encodeURIComponent(n.drive_id)}&item_id=${encodeURIComponent(n.item_id)}`).catch((e: any) => toast(e.message, true));

  const vincular = async () => {
    if (!enlace.trim()) { toast("Pegá el vínculo de OneDrive de la carpeta", true); return; }
    setGuardando(true);
    try { await api.post(`/clientes/${cliente.id}/carpetas`, { enlace: enlace.trim(), tipo }); setVinc(false); setEnlace(""); toast("Carpeta vinculada"); await cargarCarpetas(); }
    catch (e: any) { toast(e.message, true); }
    finally { setGuardando(false); }
  };
  const desvincular = async (c: ArxCarpeta) => {
    try { await api.del(`/clientes/${cliente.id}/carpetas/${c.id}`); toast("Carpeta desvinculada"); if (sel?.id === c.id) { setSel(null); setCont(null); setStack([]); } await cargarCarpetas(false); }
    catch (e: any) { toast(e.message, true); }
  };

  return (
    <Modal title={`Archivos — ${cliente.nombre}`} sub={cliente.num_id} icon="folder" size="lg" onClose={onClose}>
      <div className="arx">
        <div className="arx-tabs">
          {(carpetas || []).map((c) => (
            <span key={c.id} className={"arx-chip" + (sel?.id === c.id ? " on" : "")}>
              <button className="arx-chip-b" onClick={() => elegir(c)}><Icon name="folder" size={13} />{arxTipo(c.tipo)}</button>
              {puedeEditar && <button className="arx-x" title="Desvincular carpeta" onClick={() => desvincular(c)}><Icon name="trash" size={12} /></button>}
            </span>
          ))}
          {puedeEditar && !vinc && <button className="btn sm" onClick={() => setVinc(true)}><Icon name="plus" size={13} />Vincular carpeta</button>}
          {carpetas === null && <span className="hint">Cargando…</span>}
        </div>

        {vinc && (
          <div className="arx-vinc">
            <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="trabajo">Trabajo</option>
              <option value="facturas_venta">Facturas de venta</option>
            </select>
            <input value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder="Pegá el «Copiar vínculo» de la carpeta en OneDrive…" autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") vincular(); }} />
            <button className="btn primary sm" disabled={guardando} onClick={vincular}>{guardando ? "Vinculando…" : "Vincular"}</button>
            <button className="btn sm" onClick={() => { setVinc(false); setEnlace(""); }}>Cancelar</button>
          </div>
        )}

        {sel ? (
          <>
            <div className="arx-bc">
              {stack.map((s, i) => (
                <span key={i} className="arx-bcseg">
                  {i > 0 && <Icon name="chevron-right" size={12} />}
                  <button className="arx-crumb" disabled={i === stack.length - 1} onClick={() => irA(i)}>{s.name}</button>
                </span>
              ))}
            </div>
            <div className="arx-list">
              {cargando ? <div className="arx-empty">Cargando…</div>
                : cont && (cont.carpetas.length || cont.archivos.length) ? <>
                  {cont.carpetas.map((n) => (
                    <button key={n.item_id} className="arx-item" onClick={() => entrar(n)}>
                      <Icon name="folder" size={16} /><span className="arx-nm">{n.name}</span><Icon name="chevron-right" size={13} />
                    </button>
                  ))}
                  {cont.archivos.map((n) => (
                    <button key={n.item_id} className="arx-item arx-file" onClick={() => abrir(n)}>
                      <Icon name="file" size={16} /><span className="arx-nm">{n.name}</span><span className="arx-sz">{arxSize(n.size)}</span>
                    </button>
                  ))}
                </> : <div className="arx-empty">Carpeta vacía.</div>}
            </div>
          </>
        ) : carpetas && carpetas.length === 0 && !vinc
          ? <div className="arx-empty">Sin carpeta vinculada.</div>
          : null}
      </div>
    </Modal>
  );
}

const DEPTOS: Record<string, string> = {
  "05": "Antioquia", "08": "Atlántico", "11": "Bogotá D.C.", "13": "Bolívar", "15": "Boyacá",
  "17": "Caldas", "18": "Caquetá", "19": "Cauca", "20": "Cesar", "23": "Córdoba", "25": "Cundinamarca",
  "27": "Chocó", "41": "Huila", "44": "La Guajira", "47": "Magdalena", "50": "Meta", "52": "Nariño",
  "54": "Norte de Santander", "63": "Quindío", "66": "Risaralda", "68": "Santander", "70": "Sucre",
  "73": "Tolima", "76": "Valle del Cauca", "81": "Arauca", "85": "Casanare", "86": "Putumayo",
  "88": "Archipiélago de San Andrés", "91": "Amazonas", "94": "Guainía", "95": "Guaviare",
  "97": "Vaupés", "99": "Vichada",
};
const deptoNombre = (cod: string) => (cod ? (DEPTOS[cod.slice(0, 2)] || cod) : "");

const PESOS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
function calcDV(num: string): string {
  const d = (num || "").replace(/\D/g, "");
  if (!d) return "";
  let s = 0;
  for (let i = 0; i < d.length && i < PESOS.length; i++) s += parseInt(d[d.length - 1 - i]) * PESOS[i];
  const r = s % 11;
  return String(r < 2 ? r : 11 - r);
}
function componer(c: Cliente): string {
  return [c.primer_apellido, c.segundo_apellido, c.primer_nombre, c.otros_nombres].map((x) => (x || "").trim()).filter(Boolean).join(" ");
}
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Empata un nombre del RUT (ej. "FERNANDEZ GARRIDO MARIA BERNARDA") con un
 *  responsable de la firma por coincidencia de tokens (sin tildes, sin orden). */
function matchResponsable(nombreRut: string, resp: Responsable[]): number | null {
  const toks = (s: string) => new Set((s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter(Boolean));
  const t = toks(nombreRut);
  if (t.size < 2) return null;
  let best: number | null = null, score = 0;
  for (const r of resp) {
    const rt = toks(r.nombre);
    const inter = [...t].filter((x) => rt.has(x)).length;
    const sc = inter / Math.max(t.size, rt.size);
    if (inter >= 2 && sc > score) { best = r.id; score = sc; }
  }
  return best;
}
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtFecha = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const TAB_ICON: Record<string, string> = { ident: "user", rep: "lock", trib: "file", comercial: "cat", ica: "info", obligaciones: "clipboard-check", claves: "lock", gestion: "resp" };
function vacio(): Cliente {
  return {
    tipo_contribuyente: "Jur", tipo_documento: "NT", num_id: "", sigla: "", nombre: "", razon_social: "",
    primer_apellido: "", segundo_apellido: "", primer_nombre: "", otros_nombres: "",
    software_id: null, emisor_id: null, logo: "", objeto_social: "", representante_tipo_documento: "", representante_num_id: "",
    representante_nombre: "", representante_desde: "", representante_codigo: "", contador_nombre: "", contador_tarjeta: "", contador_desde: "",
    revisor_nombre: "", revisor_tarjeta: "", revisor_desde: "",
    email: "", email_alt: "", telefono: "", direccion: "", departamento_dane: "",
    municipio_dane: "", regimen: "Ordinario", regimen_desde: null, seccional_codigo: "", actividad_ciiu_principal: "",
    actividad_ciiu_secundaria: "", responsabilidades: [], periodicidad_iva: "", responsable_iva: null, agente_retenedor: null,
    facturador_electronico: null, gran_contribuyente: null, estado: "Act", confidencial: false, cliente_desde: "", responsable_impuestos_id: null,
    coordinador_impuestos_id: null, responsable_financiero_id: null, coordinador_financiero_id: null, responsable_registro_id: null,
    firma_contador_id: null, firma_revisor_id: null,
    responsable_cliente: "", email_responsable_cliente: "", contacto_cobro: "", celular_cobro: "",
    grupo: "", notas: "", archivo_propuesta: "", ruta_trabajo: "", ruta_generador: "", rut_actualizado: "", servicios: [], municipios_ica: [], obligaciones: [],
  };
}

export function Clientes({ esSuper, esAdmin, puede, active = true }: { esSuper: boolean; esAdmin: boolean; puede: (c: string) => boolean; active?: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState<ClienteListItem[]>([]);
  const [actualizado, setActualizado] = useState("");
  const [quick, setQuick] = useState("");   // filtro rápido activo
  const [edit, setEdit] = useState<Cliente | null>(null);
  const [verClaves, setVerClaves] = useState<ClienteListItem | null>(null);
  const [verDian, setVerDian] = useState<ClienteListItem | null>(null);
  const [verArchivos, setVerArchivos] = useState<ClienteListItem | null>(null);
  const [software, setSoftware] = useState<CatItem[]>([]);
  const [roles, setRoles] = useState<CatItem[]>([]);
  const [obligTipos, setObligTipos] = useState<ObligTipo[]>([]);
  const [resp, setResp] = useState<Responsable[]>([]);
  const [tiposDoc, setTiposDoc] = useState<{ codigo: string; descripcion: string }[]>([]);
  const [respsCat, setRespsCat] = useState<{ codigo: string; descripcion: string }[]>([]);
  const [emisores, setEmisores] = useState<{ id: number; nombre: string; prefijo: string }[]>([]);

  const load = () => api.get("/clientes").then((r: ClienteListItem[]) => { setRows(r); setActualizado(new Date().toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })); }).catch((e) => toast(e.message, true));
  // Catálogos de apoyo: una sola vez al montar (no cambian al navegar).
  useEffect(() => {
    api.get("/catalogos/software").then(setSoftware).catch(() => {});
    api.get("/catalogos/rol-servicio").then(setRoles).catch(() => {});
    api.get("/catalogos/obligacion-tipo").then(setObligTipos).catch(() => {});
    api.get("/responsables").then(setResp).catch(() => {});
    api.get("/catalogos/tipo-documento").then(setTiposDoc).catch(() => {});
    api.get("/catalogos/responsabilidad").then(setRespsCat).catch(() => {});
    api.get("/catalogos/emisor").then((es: any[]) => setEmisores(es.filter((e) => e.activo))).catch(() => {});
  }, []); // eslint-disable-line
  // Carga al montar y al volver a la pestaña, pero solo si hubo escrituras desde la
  // última vez (keep-alive + epoch de datos): no re-consulta en navegación sin cambios.
  useActiveReload(active, load);

  const [autoRut, setAutoRut] = useState(false);
  const [orden, setOrden] = useState<number[]>([]);   // orden visible de la grilla (para navegar)
  const abrir = async (id: number, rut = false) => {
    try { const cli = await api.get(`/clientes/${id}`); setAutoRut(rut); setEdit(cli); } catch (e: any) { toast(e.message, true); }
  };
  const vecino = (dir: "prev" | "next"): number | undefined => {
    if (!edit || !edit.id) return undefined;
    const i = orden.indexOf(edit.id);
    if (i < 0) return undefined;
    return orden[dir === "next" ? i + 1 : i - 1];
  };

  const filtered = useMemo(() => {
    // La búsqueda por texto ahora la hace el buscador global de la grilla (todas las columnas).
    // Aquí solo quedan los filtros rápidos (chips).
    return rows.filter((r) => {
      if (quick === "act" && r.estado !== "Act") return false;
      if (quick === "ina" && r.estado !== "Ina") return false;
      if (quick === "jur" && r.tipo_contribuyente !== "Jur") return false;
      if (quick === "nat" && r.tipo_contribuyente !== "Nat") return false;
      if (quick === "noclave" && r.tiene_password) return false;
      if (quick === "rev" && !r.obligaciones_por_revisar) return false;
      return true;
    });
  }, [rows, quick]);

  const qfiltros = [
    { k: "", lbl: "Todos", n: rows.length },
    { k: "act", lbl: "Activos", n: rows.filter((r) => r.estado === "Act").length },
    { k: "ina", lbl: "Inactivos", n: rows.filter((r) => r.estado === "Ina").length },
    { k: "jur", lbl: "Jurídicas", n: rows.filter((r) => r.tipo_contribuyente === "Jur").length },
    { k: "nat", lbl: "Naturales", n: rows.filter((r) => r.tipo_contribuyente === "Nat").length },
    { k: "noclave", lbl: "Sin clave DIAN", n: rows.filter((r) => !r.tiene_password).length },
    { k: "rev", lbl: "Por revisar", n: rows.filter((r) => r.obligaciones_por_revisar).length },
  ];

  const cols: Column<ClienteListItem>[] = useMemo(() => [
    { key: "num_id", label: "ID", type: "code", align: "left", sortable: true, filterable: true, width: "15ch", value: (r) => r.num_id,
      render: (r) => <span className="idcell" title={r.rut_actualizado ? `RUT tomado: ${fmtFecha(r.rut_actualizado)}` : "Sin comparar con RUT"}><span className={"rut-dot" + (r.rut_actualizado ? " ok" : "")} />{r.num_id}{r.confidencial && <span title="Cliente confidencial (solo supervisores)" style={{ marginLeft: 4 }}>🔒</span>}{r.obligaciones_por_revisar && <span className="rev-dot" title="Obligaciones DIAN por revisar" />}</span> },
    { key: "nombre", label: "Nombre / Razón social", sortable: true, filterable: true, width: "55ch", value: (r) => r.nombre, tip: (r) => r.nombre || "" },
    { key: "tipo", label: "Tipo", type: "status", filterable: true, value: (r) => r.tipo_contribuyente, render: (r) => <span className={"tag " + (r.tipo_contribuyente === "Jur" ? "jur" : "nat")}>{r.tipo_contribuyente}</span> },
    { key: "email", label: "Email", sortable: true, filterable: true, width: "26ch", value: (r) => r.email, tip: (r) => r.email || "" },
    { key: "regimen", label: "Régimen", sortable: true, filterable: true, value: (r) => r.regimen },
    { key: "estado", label: "Estado", type: "status", filterable: true, value: (r) => (r.estado === "Act" ? "Activo" : "Inactivo"), render: (r) => <span className={"tag " + (r.estado === "Act" ? "act" : "ina")}>{r.estado === "Act" ? "Activo" : "Inactivo"}</span> },
    { key: "eqimp", label: "Equipo Impto", sortable: true, filterable: true, width: "16ch",
      value: (r) => [r.coord_imp_apodo, r.resp_imp_apodo].filter(Boolean).join(" - "),
      tip: (r) => [
        r.coord_imp_nombre && `Coord. Impuestos: ${r.coord_imp_nombre}`,
        r.resp_imp_nombre && `Resp. Impuestos: ${r.resp_imp_nombre}`,
      ].filter(Boolean).join("\n"),
      render: (r) => {
        const t = [r.coord_imp_apodo, r.resp_imp_apodo].filter(Boolean).join(" - ");
        return t ? <span className="equipo">{t}</span> : <span className="muted">—</span>;
      } },
    { key: "eqfin", label: "Equipo Finanzas", sortable: true, filterable: true, width: "16ch",
      value: (r) => [r.coord_fin_apodo, r.resp_fin_apodo].filter(Boolean).join(" - "),
      tip: (r) => [
        r.coord_fin_nombre && `Coord. Financiero: ${r.coord_fin_nombre}`,
        r.resp_fin_nombre && `Resp. Financiero: ${r.resp_fin_nombre}`,
      ].filter(Boolean).join("\n"),
      render: (r) => {
        const t = [r.coord_fin_apodo, r.resp_fin_apodo].filter(Boolean).join(" - ");
        return t ? <span className="equipo eq-fin">{t}</span> : <span className="muted">—</span>;
      } },
    { key: "srv", label: "Servicios", align: "center", total: true, filterable: true, value: (r) => r.n_servicios, render: (r) => <span className="pill">{r.n_servicios}</span> },
    { key: "ica", label: "Mun. ICA", align: "center", total: true, filterable: true, value: (r) => r.n_municipios, render: (r) => <span className="pill">{r.n_municipios}</span> },
  ], []);

  // Menú de clic derecho (reemplaza la columna "Acciones", que crecía mucho).
  const menuItems = (r: ClienteListItem): MenuItem[] => {
    const top: MenuItem[] = [];      // Abrir ficha primero, separado del resto.
    if (puede("clientes.editar")) top.push({ label: "Abrir ficha", icon: "edit", onClick: () => abrir(r.id) });
    const rest: MenuItem[] = [];
    if (puede("claves.ver")) rest.push(
      { label: "Ver claves del cliente", icon: "lock", onClick: () => setVerClaves(r) },
      { label: "Ver claves DIAN", icon: "landmark", onClick: () => setVerDian(r) },
    );
    if (puede("clientes.ver")) rest.push({ label: "Ver archivos", icon: "folder", onClick: () => setVerArchivos(r) });
    if (puede("clientes.editar")) rest.push({ label: "Comparar con RUT", icon: "upload", onClick: () => abrir(r.id, true) });
    if (top.length && rest.length) top.push({ sep: true, label: "" });
    return [...top, ...rest];
  };
  const { onContextMenu, menu } = useGridMenu({ rows, getKey: (r) => r.id, items: menuItems });
  // Menú "Acciones" de la barra (agrupa Nuevo cliente + Nuevo desde RUT).
  const [accMenu, setAccMenu] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <div className="card gframe gframe-sinh">
        <div className="gframe-body" onContextMenu={onContextMenu}>
          <DataGrid columns={cols} rows={filtered} getKey={(r) => r.id} label="Clientes" emptyLabel="Sin clientes."
            storageKey="clientes" searchable exportable={puede("clientes.exportar")} fitRows
            toolbar={<>
              <div className="qfbar">
                {qfiltros.map((f) => (
                  <button key={f.k} className={"qf" + (quick === f.k ? " on" : "")} onClick={() => setQuick(f.k)}>
                    {f.lbl}<span className="n">{f.n}</span>
                  </button>
                ))}
              </div>
              {puede("clientes.crear") && <span className="gf-end"><button className="btn primary sm" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAccMenu({ x: b.left, y: b.bottom + 4 }); }}>Acciones<Icon name="chevron-down" size={15} /></button></span>}
            </>}
            onView={(rs) => setOrden(rs.map((r) => r.id))} />
        </div>
        <div className="gframe-foot">
          {rows.length} cliente{rows.length === 1 ? "" : "s"}
          {quick && <><span className="gf-dot">·</span> {filtered.length} en vista</>}
          {actualizado && <><span className="gf-dot">·</span> Actualizado: {actualizado}</>}
        </div>
      </div>
      {edit && <Ficha cliente={edit} autoRut={autoRut} software={software} setSoftware={setSoftware} roles={roles} setRoles={setRoles} obligTipos={obligTipos} setObligTipos={setObligTipos} resp={resp} tiposDoc={tiposDoc} setTiposDoc={setTiposDoc} respsCat={respsCat} setRespsCat={setRespsCat} emisores={emisores} esSuper={esSuper} esAdmin={esAdmin} veConf={esSuper || puede("clientes.ver_confidencial")} puedeEliminar={puede("clientes.eliminar")} puede={puede}
        prevId={vecino("prev") ?? null} nextId={vecino("next") ?? null} onGo={abrir} reload={load}
        buscarPorNit={(nit) => { const d = (nit || "").replace(/\D/g, ""); const r = rows.find((x) => (x.num_id || "").replace(/\D/g, "") === d); return r ? { id: r.id, nombre: r.nombre } : null; }}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {verClaves && <ClavesClienteModal cliente={verClaves} onClose={() => setVerClaves(null)} />}
      {verDian && <ClavesDianModal cliente={verDian} onClose={() => setVerDian(null)} />}
      {verArchivos && <ArchivosClienteModal cliente={verArchivos} puede={puede} onClose={() => setVerArchivos(null)} />}
      {menu}
      {accMenu && <ContextMenu x={accMenu.x} y={accMenu.y} onClose={() => setAccMenu(null)} items={[
        { label: "Nuevo cliente", icon: "plus", onClick: () => { setAutoRut(false); setEdit(vacio()); } },
        { label: "Nuevo desde RUT", icon: "upload", onClick: () => { setAutoRut(true); setEdit(vacio()); } },
      ]} />}
    </>
  );
}

const TABS = [["ident", "Identificación"], ["trib", "Tributario"], ["comercial", "Comercial"], ["ica", "Municipios ICA"], ["obligaciones", "Obligaciones"], ["claves", "Claves"], ["gestion", "Gestión"]] as const;
// Escala de complejidad del cliente (índice 0..6). "" (vacío) = sin clasificar.
const NIV_CLI = ["No aplica", "Muy baja", "Baja", "Media", "Media-alta", "Alta", "Crítica"];

interface RutDiff { label: string; actual: string; propuesto: string; check: boolean; apply: (o: Cliente) => Cliente; info?: boolean; }

// Códigos de representación del RUT (casilla 98).
const REP_CODES: [string, string][] = [
  ["01", "Administrador judicial"], ["02", "Administrador privado"],
  ["03", "Agente exclusivo de negocios en Colombia"], ["04", "Agente oficioso"],
  ["05", "Albacea"], ["06", "Apoderado especial"], ["07", "Apoderado general"],
  ["08", "Asignatario"], ["09", "Comunero"], ["10", "Curador"], ["11", "Donatario"],
  ["12", "Factor"], ["13", "Funcionario delegado para cumplir obligaciones formales"],
  ["14", "Heredero con administración de bienes"], ["15", "Liquidador"],
  ["16", "Mandatario"], ["17", "Padre"], ["18", "Representante legal principal"],
  ["19", "Representante legal suplente"], ["20", "Síndico"], ["21", "Tutor"],
  ["99", "Otra representación"],
];

// ¿aplica esta obligación DIAN al cliente? Se evalúa por su DISPARADOR (anclaje estable,
// no por el código que puede renombrarse). Debe coincidir con la lógica del Calendario.
// La regla de aplicabilidad DIAN vive SOLO en el backend (Maestros = fuente única):
// el botón "Generar DIAN" consulta /clientes/derivar-preview para no duplicarla aquí.

function Ficha({ cliente, autoRut, software, setSoftware, roles, setRoles, obligTipos, setObligTipos, resp, tiposDoc, setTiposDoc, respsCat, setRespsCat, emisores, esSuper, esAdmin, veConf, puedeEliminar, puede, prevId, nextId, onGo, reload, buscarPorNit, onClose, onSaved }: {
  cliente: Cliente; autoRut?: boolean; software: CatItem[]; setSoftware: (fn: (p: CatItem[]) => CatItem[]) => void;
  roles: CatItem[]; setRoles: (fn: (p: CatItem[]) => CatItem[]) => void;
  obligTipos: ObligTipo[]; setObligTipos: (fn: (p: ObligTipo[]) => ObligTipo[]) => void; resp: Responsable[];
  tiposDoc: { codigo: string; descripcion: string }[];
  setTiposDoc: (fn: (p: { codigo: string; descripcion: string }[]) => { codigo: string; descripcion: string }[]) => void;
  respsCat: { codigo: string; descripcion: string }[];
  setRespsCat: (fn: (p: { codigo: string; descripcion: string }[]) => { codigo: string; descripcion: string }[]) => void;
  emisores: { id: number; nombre: string; prefijo: string }[];
  esSuper: boolean; esAdmin: boolean; veConf: boolean; puedeEliminar: boolean; puede: (c: string) => boolean;
  prevId?: number | null; nextId?: number | null; onGo?: (id: number) => void; reload?: () => void;
  buscarPorNit?: (numId: string) => { id: number; nombre: string } | null;
  onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const confirmar = useConfirm();
  const [c, setC] = useState<Cliente>({ ...cliente });
  const [tab, setTab] = useState("ident");
  const [min, setMin] = useState(false);              // ficha minimizada a píldora
  const [clave, setClave] = useState("");
  const [claveTouched, setClaveTouched] = useState(false);
  const [showPw, setShowPw] = useState(false);
  useEffect(() => { if (autoRut) compararRut(); }, []); // eslint-disable-line
  useEffect(() => { api.get("/catalogos/grupo-economico").then(setGruposCat).catch(() => {}); }, []);
  useEffect(() => { api.get("/catalogos/portal").then(setPortalesCat).catch(() => {}); }, []);
  const [rutItems, setRutItems] = useState<RutDiff[] | null>(null);
  const [rutNit, setRutNit] = useState<{ leido: string; coincide: boolean } | null>(null);
  const [rutCargando, setRutCargando] = useState(false);
  const [repIdx, setRepIdx] = useState<number | null>(null);   // fila que se está replicando
  const [soloPend, setSoloPend] = useState(false);             // grilla Comercial: solo cobros pendientes
  const [nuevoSrv, setNuevoSrv] = useState(false);             // abrir modal "Nuevo cobro"
  const [gruposCat, setGruposCat] = useState<CatItem[]>([]);   // catálogo de grupos económicos
  const [portalesCat, setPortalesCat] = useState<CatItem[]>([]);          // catálogo de portales
  const [claves, setClaves] = useState<ClienteClave[]>([]);              // claves del cliente
  const { reveladas, toggle: revelarClave, ocultar: ocultarClaves } = useReveladas((id) => `/clientes/${cliente.id}/claves/${id}/revelar`, toast);
  const [claveEdit, setClaveEdit] = useState<ClienteClave | "new" | null>(null);
  // Claves de portales: se cargan al abrir la pestaña; la clave en claro se pide aparte.
  const cargarClaves = () => { if (cliente.id) api.get(`/clientes/${cliente.id}/claves`).then(setClaves).catch(() => {}); };
  useEffect(() => { ocultarClaves(); if (tab === "claves") cargarClaves(); }, [tab]); // eslint-disable-line
  // Complejidad (nivel BASE del cliente): tabla propia, se edita aquí y se guarda sola
  // (no entra en el payload del cliente). El Calendario la LEE para modular las etapas.
  const [complej, setComplej] = useState<number | null>(null);
  useEffect(() => { if (tab === "obligaciones" && cliente.id) api.get(`/clientes/${cliente.id}/complejidad`).then((r) => setComplej(r.base ?? null)).catch(() => {}); }, [tab]); // eslint-disable-line
  const guardarComplej = async (v: number | null) => {
    if (!cliente.id) return;
    const prev = complej; setComplej(v);
    try { await api.put(`/clientes/${cliente.id}/complejidad`, { base: v }); toast("Complejidad actualizada ✓"); }
    catch (e: any) { setComplej(prev); toast(e.message, true); }
  };
  const borrarClave = async (k: ClienteClave) => {
    if ((await confirmar({ titulo: "Eliminar clave", mensaje: `Se eliminará la credencial de "${k.portal || "portal"}" (${k.usuario || "sin usuario"}).`, peligro: true, confirmar: "Eliminar" })) !== "si") return;
    try { await api.del(`/clientes/${cliente.id}/claves/${k.id}`); cargarClaves(); toast("Eliminada"); }
    catch (e: any) { toast(e.message, true); }
  };
  const claveCols: Column<ClienteClave>[] = [
    { key: "portal", label: "Portal", sortable: true, filterable: true, minWidth: "150px", value: (k) => k.portal || "", render: (k) => k.portal || "—" },
    { key: "url", label: "URL", sortable: true, filterable: true, minWidth: "180px", value: (k) => k.url || "", render: (k) => k.url
        ? <a href={/^https?:\/\//i.test(k.url) ? k.url : "https://" + k.url} target="_blank" rel="noreferrer" onMouseDown={(e) => e.stopPropagation()} style={{ color: "var(--primary)", textDecoration: "none" }} title={k.url}>{k.url}</a>
        : <span className="hint">—</span> },
    { key: "odbc_nombre", label: "Nombre ODBC", sortable: true, filterable: true, minWidth: "140px", value: (k) => k.odbc_nombre || "", render: (k) => k.odbc_nombre || <span className="hint">—</span> },
    { key: "odbc_ip", label: "IP", sortable: true, filterable: true, minWidth: "120px", value: (k) => k.odbc_ip || "", render: (k) => k.odbc_ip || <span className="hint">—</span> },
    { key: "odbc_dbf", label: "DBF", sortable: true, filterable: true, minWidth: "150px", value: (k) => k.odbc_dbf || "", render: (k) => k.odbc_dbf || <span className="hint">—</span> },
    { key: "usuario", label: "Usuario", sortable: true, filterable: true, minWidth: "160px", value: (k) => k.usuario || "", render: (k) => k.usuario || "—" },
    { key: "clave", label: "Clave", minWidth: "210px", value: () => "",
      render: (k) => <ClaveCell revealed={reveladas[k.id]} tiene_clave={k.tiene_clave}
        onToggle={() => revelarClave(k.id)} onCopy={(t) => copiar(t, toast)} /> },
    { key: "comentario", label: "Comentario", sortable: true, filterable: true, minWidth: "180px", value: (k) => k.comentario || "", render: (k) => k.comentario || "—" },
  ];
  // Al navegar a otro registro el modal NO se remonta (evita el "salto"): refrescamos el estado aquí.
  const primera = useRef(true);
  const icaSeedRef = useRef<number | null>(null);   // ¿ya se evaluó la siembra del domicilio ICA para este cliente?
  // Marca de tiempo con la que se cargó la ficha (control de concurrencia optimista:
  // se manda al guardar; si otro guardó entretanto, el backend devuelve 409).
  const baseTs = useRef<string>((cliente as any).actualizado_at || "");
  useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    setC({ ...cliente }); setTab("ident"); setClave(""); setClaveTouched(false);
    setShowPw(false); setRutItems(null); setRutNit(null); icaSeedRef.current = null; setMin(false);
    baseTs.current = (cliente as any).actualizado_at || "";
  }, [cliente.id]); // eslint-disable-line
  const nuevo = !cliente.id;
  const jur = c.tipo_contribuyente === "Jur";
  const set = (k: keyof Cliente, v: any) => setC((o) => ({ ...o, [k]: v }));
  const tieneResp = (cod: string) => (c.responsabilidades || []).some((r) => r.codigo === cod);
  // Al cambiar las responsabilidades (p. ej. al traerlas del RUT) se valida y ajusta:
  //  · Régimen: con 47 (RST) => "Simple"; sin 47 => "Ordinario".
  //  · Periodicidad IVA: RST => "Anual"; sin 47 ni 48 => se limpia; con 48 no puede ser "Anual".
  useEffect(() => {
    if (!(c.responsabilidades || []).length) return;   // sin responsabilidades cargadas: no inferir
    const rstNow = tieneResp("47");
    if (rstNow && c.regimen !== "Simple") set("regimen", "Simple");
    if (!rstNow && c.regimen === "Simple") set("regimen", "Ordinario");
    if (rstNow) { if (c.periodicidad_iva !== "Anual") set("periodicidad_iva", "Anual"); }
    else if (!tieneResp("48")) { if (c.periodicidad_iva) set("periodicidad_iva", ""); }
    else if (c.periodicidad_iva === "Anual") set("periodicidad_iva", "");
  }, [c.responsabilidades]); // eslint-disable-line

  const setTipo = (v: "Nat" | "Jur") => setC((o) => ({ ...o, tipo_contribuyente: v, tipo_documento: v === "Jur" ? "NT" : (o.tipo_documento === "NT" ? "CC" : o.tipo_documento) }));

  // servicios / municipios helpers
  const srv = c.servicios;
  const ica = c.municipios_ica;
  const delSrv = (i: number) => setC((o) => ({ ...o, servicios: o.servicios.filter((_, j) => j !== i) }));
  const addSrvObj = (s: Servicio) => setC((o) => ({ ...o, servicios: [...o.servicios, s] }));
  // Grilla de servicios en modo lectura: nombre del rol, orden y vista ordenada+filtrada.
  const rolName = (id: number | null | undefined) => roles.find((r) => r.id === id)?.descripcion || "—";
  // Filtra (Solo pendientes) y ordena por período por defecto; el DataGrid re-ordena al clic.
  const srvVista = srv.map((s, i) => ({ s, i }))
    .filter(({ s }) => !soloPend || !s.facturacion_id)
    .sort((a, b) => (a.s.periodo || "").localeCompare(b.s.periodo || ""));
  const srvCols: Column<{ s: Servicio; i: number }>[] = [
    { key: "rol", label: "Rol del servicio", sortable: true, filterable: true, minWidth: "190px", value: (r) => rolName(r.s.rol_servicio_id) },
    { key: "desc", label: "Descripción", sortable: true, filterable: true, width: "200px", minWidth: "140px", value: (r) => r.s.nota || "" },
    { key: "factura", label: "Factura", type: "status", sortable: true, filterable: true, width: "84px", align: "center", value: (r) => r.s.forma_facturacion || "" },
    { key: "periodo", label: "Periodo", sortable: true, filterable: true, align: "center", width: "100px", value: (r) => r.s.periodo || "" },
    { key: "valor", label: "Valor", type: "money", sortable: true, total: true, value: (r) => Number(r.s.valor_servicio) || 0, formatter: (v) => pesos(v as number), render: (r) => <span>{fmtMiles(r.s.valor_servicio) || "—"}</span> },
    { key: "vendedor", label: "Vendedor", sortable: true, filterable: true, minWidth: "130px", value: (r) => r.s.vendedor || "" },
    { key: "pct", label: "% Com.", align: "right", width: "80px", sortable: true, value: (r) => Number(r.s.pct_comision) || 0, render: (r) => <span>{r.s.pct_comision ?? "—"}</span> },
    {
      key: "estado", label: "Estado", type: "status", align: "center", width: "92px", sortable: true, filterable: true,
      value: (r) => r.s.facturacion_id ? "Facturado" : "Pendiente",
      render: (r) => r.s.facturacion_id
        ? <span className="pill" style={{ background: "var(--ok)", color: "#fff" }} title="Facturado en este período">Fact</span>
        : <span className="pill" title="Pendiente por facturar">Pend</span>,
    },
  ];
  // Replica el cobro de la fila `i` a N períodos mensuales consecutivos desde su
  // período base (omite los períodos que ya existan para el mismo rol).
  const replicarSrv = (i: number, n: number) => setC((o) => {
    const base = o.servicios[i];
    if (!base?.periodo) return o;
    const nuevos: Servicio[] = [];
    for (let k = 0; k < n; k++) {
      const per = addMeses(base.periodo, k);
      const existe = o.servicios.some((s) => s.rol_servicio_id === base.rol_servicio_id && s.periodo === per)
        || nuevos.some((s) => s.periodo === per);
      if (existe) continue;
      nuevos.push({ ...base, id: undefined, periodo: per, facturacion_id: null });
    }
    return nuevos.length ? { ...o, servicios: [...o.servicios, ...nuevos] } : o;
  });
  const setIca = (i: number, patch: Partial<MunicipioIca>) => setC((o) => ({ ...o, municipios_ica: o.municipios_ica.map((m, j) => j === i ? { ...m, ...patch } : m) }));
  const addIca = () => setC((o) => ({ ...o, municipios_ica: [...o.municipios_ica, { municipio_dane: "", municipio: "", ciiu: "", hace_ica: false, hace_reteica: false, hace_autoreteica: false, exogena_distrital: false }] }));
  const delIca = (i: number) => setC((o) => ({ ...o, municipios_ica: o.municipios_ica.filter((_, j) => j !== i) }));
  const chkStyle = { width: 16, height: 16, accentColor: "var(--primary)" } as const;
  const icaCols: Column<{ m: MunicipioIca; i: number }>[] = [
    { key: "municipio", label: "Municipio (DANE)", minWidth: "230px", value: (r) => r.m.municipio || r.m.municipio_dane || "", render: (r) => <MunicipioCombo value={r.m.municipio_dane} onChange={(mn) => setIca(r.i, { municipio_dane: mn.codigo, municipio: mn.nombre })} /> },
    { key: "ciiu", label: "CIIU (ICA)", minWidth: "190px", value: (r) => r.m.ciiu || "", render: (r) => <CiiuCombo value={r.m.ciiu} onChange={(code) => setIca(r.i, { ciiu: code })} /> },
    { key: "ica", label: "ICA", width: "78px", align: "center", value: (r) => (r.m.hace_ica ? "1" : ""), render: (r) => <input type="checkbox" checked={r.m.hace_ica} onChange={(e) => setIca(r.i, { hace_ica: e.target.checked })} style={chkStyle} /> },
    { key: "reteica", label: "ReteICA", width: "92px", align: "center", value: (r) => (r.m.hace_reteica ? "1" : ""), render: (r) => <input type="checkbox" checked={r.m.hace_reteica} onChange={(e) => setIca(r.i, { hace_reteica: e.target.checked })} style={chkStyle} /> },
    { key: "autoreteica", label: "AutoReteICA", width: "112px", align: "center", value: (r) => (r.m.hace_autoreteica ? "1" : ""), render: (r) => <input type="checkbox" checked={r.m.hace_autoreteica} onChange={(e) => setIca(r.i, { hace_autoreteica: e.target.checked })} style={chkStyle} /> },
    { key: "exogena", label: "Exógena distrital", width: "130px", align: "center", value: (r) => (r.m.exogena_distrital ? "1" : ""), render: (r) => <input type="checkbox" checked={r.m.exogena_distrital} onChange={(e) => setIca(r.i, { exogena_distrital: e.target.checked })} style={chkStyle} /> },
  ];
  // El municipio de domicilio del cliente es, por defecto, el primer municipio ICA (con su
  // actividad principal como CIIU). `force` sobreescribe el CIIU (se usa al leer el RUT).
  const conDomicilioIca = (o: Cliente, munDane: string, ciiu: string, force = false): Cliente => {
    if (!munDane) return o;
    const list = [...(o.municipios_ica || [])];
    const idx = list.findIndex((m) => m.municipio_dane === munDane);
    if (idx >= 0) {
      if (ciiu && (force || !list[idx].ciiu)) list[idx] = { ...list[idx], ciiu };
    } else {
      list.unshift({ municipio_dane: munDane, municipio: "", ciiu: ciiu || "", hace_ica: false, hace_reteica: false, hace_autoreteica: false, exogena_distrital: false });
    }
    return { ...o, municipios_ica: list };
  };
  // Al abrir la pestaña ICA por primera vez para este cliente, si está vacía siembra el domicilio.
  useEffect(() => {
    if (tab !== "ica") return;
    const cid = cliente.id ?? 0;
    if (icaSeedRef.current === cid) return;
    icaSeedRef.current = cid;
    if (c.municipios_ica.length === 0 && c.municipio_dane) {
      setC((o) => conDomicilioIca(o, o.municipio_dane, o.actividad_ciiu_principal || "", false));
    }
  }, [tab]); // eslint-disable-line
  const [oblDraft, setOblDraft] = useState<{ obligacion_tipo_id: number | null } | null>(null);
  const obl = c.obligaciones ?? [];
  const delObl = async (row: Obligacion) => {
    const otid = row.obligacion_tipo_id;
    const t = tipoDe(otid);
    const nombre = t ? `${t.codigo} — ${t.descripcion}` : "esta obligación";
    // Si el cliente ya tiene entradas en el Calendario para esta obligación, no se puede quitar.
    if (!nuevo && c.id && otid) {
      try {
        const r: any = await api.get(`/clientes/${c.id}/obligacion/${otid}/entradas-calendario`);
        if (r.tiene) { toast(`No se puede quitar «${t?.descripcion ?? nombre}»: tiene ${r.n} registro(s) de cumplimiento/revisión en el Calendario. Desactívala o elimina esos registros primero.`, true); return; }
      } catch { /* endpoint no disponible: el guardado valida igual en el servidor */ }
    }
    if ((await confirmar({ titulo: "Quitar obligación", mensaje: `Se quitará «${nombre}» de este cliente.`, peligro: true, confirmar: "Quitar" })) !== "si") return;
    setC((o) => ({ ...o, obligaciones: (o.obligaciones ?? []).filter((x) => x !== row) }));
  };
  const tipoDe = (id: number | null) => obligTipos.find((t) => t.id === id) || null;
  // Quitar una responsabilidad del RUT: si el cliente tiene obligaciones DIAN asignadas,
  // avisar (quedará «por revisar»; las obligaciones no se quitan solas) y pedir confirmación.
  const quitarResp = async (codigo: string) => {
    const r = (c.responsabilidades || []).find((x) => x.codigo === codigo);
    const nombre = r ? `${r.codigo} — ${r.descripcion}` : codigo;
    const nDian = (c.obligaciones || []).filter((o) => tipoDe(o.obligacion_tipo_id)?.origen === "dian").length;
    if (nDian > 0) {
      const ok = await confirmar({
        titulo: "Quitar responsabilidad",
        mensaje: `Vas a quitar «${nombre}». El cliente tiene ${nDian} obligación(es) DIAN asignada(s); estas NO se quitan solas, así que quedará marcado «por revisar». Revisa luego sus obligaciones. ¿Quitar la responsabilidad?`,
        peligro: true, confirmar: "Quitar",
      });
      if (ok !== "si") return;
    }
    setC((o) => ({ ...o, responsabilidades: (o.responsabilidades || []).filter((x) => x.codigo !== codigo) }));
  };
  // Columnas de la Grilla CyC para las obligaciones del cliente (solo lectura: los
  // campos vienen del catálogo; desde aquí solo se asigna o se quita).
  const oblCols: Column<Obligacion>[] = [
    { key: "codigo", label: "Código", sortable: true, filterable: true, width: "130px",
      value: (r) => tipoDe(r.obligacion_tipo_id)?.codigo || "",
      render: (r) => { const t = tipoDe(r.obligacion_tipo_id); return t ? <span className="pill">{t.codigo}</span> : <span className="muted">—</span>; } },
    { key: "descripcion", label: "Obligación", sortable: true, filterable: true, width: "34ch",
      value: (r) => tipoDe(r.obligacion_tipo_id)?.descripcion || "",
      tip: (r) => tipoDe(r.obligacion_tipo_id)?.descripcion || "" },
    { key: "ente", label: "Ente", sortable: true, filterable: true, width: "150px",
      value: (r) => tipoDe(r.obligacion_tipo_id)?.ente || "" },
    { key: "criterio", label: "Criterio", sortable: true, filterable: true, width: "150px",
      value: (r) => { const t = tipoDe(r.obligacion_tipo_id); return t ? (OBL_CRIT_TXT[t.criterio] || t.criterio) : ""; } },
    { key: "disparador", label: "Disparador (DIAN)", sortable: true, filterable: true, width: "190px",
      value: (r) => { const t = tipoDe(r.obligacion_tipo_id); return t ? (OBL_DISP_TXT[t.disparador] ?? t.disparador) : ""; } },
  ];
  const abrirNuevaObl = () => setOblDraft({ obligacion_tipo_id: null });
  const guardarObl = () => {
    if (!oblDraft) return;
    if (!oblDraft.obligacion_tipo_id) { toast("Elige la obligación del catálogo", true); return; }
    if (obl.some((o) => o.obligacion_tipo_id === oblDraft.obligacion_tipo_id)) { toast("Esa obligación ya está en el cliente", true); return; }
    setC((o) => ({ ...o, obligaciones: [...(o.obligaciones ?? []), mkObl(oblDraft.obligacion_tipo_id!)] }));
    setOblDraft(null);
  };
  // Revisar obligaciones DIAN (100% manual, nada se aplica solo). Pide al backend
  // qué aplica y calcula el diff contra lo que la ficha tiene: FALTAN (aplicables
  // que no están) y SOBRAN (DIAN presentes que ya no aplican). Las manuales
  // (origen != 'dian') nunca entran a estas listas.
  const [revisar, setRevisar] = useState<{ faltan: number[]; sobran: number[] } | null>(null);
  const [revisando, setRevisando] = useState(false);
  const abrirRevisar = async () => {
    if (!(c.responsabilidades || []).length) { toast("Primero importa el RUT (no hay responsabilidades para revisar).", true); return; }
    setRevisando(true);
    try {
      const r = await api.query("/clientes/derivar-preview", c);
      const aplic = (r.aplican || []) as number[];
      const aplicSet = new Set(aplic);
      const present = (c.obligaciones ?? []).map((o) => o.obligacion_tipo_id);
      const presentSet = new Set(present);
      const faltan = aplic.filter((id) => !presentSet.has(id));
      const sobran = present.filter((id) => id != null && tipoDe(id)?.origen === "dian" && !aplicSet.has(id)) as number[];
      setRevisar({ faltan, sobran });
    } catch (e: any) { toast(e.message, true); }
    finally { setRevisando(false); }
  };
  const mkObl = (id: number) => { const t = tipoDe(id); return { obligacion_tipo_id: id, periodicidad: t?.periodicidad || "Anual", desde: "", observaciones: "" }; };
  const agregarFaltante = (id: number) => {
    setC((o) => ({ ...o, obligaciones: [...(o.obligaciones ?? []), mkObl(id)] }));
    setRevisar((rv) => rv && { ...rv, faltan: rv.faltan.filter((x) => x !== id) });
  };
  const agregarTodasFaltantes = () => {
    const ids = revisar?.faltan ?? [];
    if (!ids.length) return;
    setC((o) => ({ ...o, obligaciones: [...(o.obligaciones ?? []), ...ids.map(mkObl)] }));
    setRevisar((rv) => rv && { ...rv, faltan: [] });
  };
  const quitarSobrante = async (id: number) => {
    const t = tipoDe(id);
    if ((await confirmar({ titulo: "Quitar obligación", mensaje: `Se quitará «${t?.descripcion || id}» del cliente. Puede haberse puesto a mano a propósito.`, peligro: true, confirmar: "Quitar" })) !== "si") return;
    setC((o) => ({ ...o, obligaciones: (o.obligaciones ?? []).filter((x) => x.obligacion_tipo_id !== id) }));
    setRevisar((rv) => rv && { ...rv, sobran: rv.sobran.filter((x) => x !== id) });
  };
  const quitarTodasSobrantes = async () => {
    const ids = revisar?.sobran ?? [];
    if (!ids.length) return;
    if ((await confirmar({ titulo: "Quitar obligaciones sobrantes", mensaje: `Se quitarán ${ids.length} obligación(es) DIAN que ya no aplican según el RUT. Revisa que ninguna se haya puesto a mano a propósito.`, peligro: true, confirmar: "Quitar todas" })) !== "si") return;
    const s = new Set(ids);
    setC((o) => ({ ...o, obligaciones: (o.obligaciones ?? []).filter((x) => !s.has(x.obligacion_tipo_id ?? -1)) }));
    setRevisar((rv) => rv && { ...rv, sobran: [] });
  };

  const nombreFinal = jur ? (c.razon_social || c.nombre) : (componer(c) || c.nombre);

  const verOcultarClave = async () => {
    if (showPw) { setShowPw(false); return; }
    // Al revelar: si hay clave guardada y aún no está cargada, la trae descifrada.
    if (!claveTouched && !clave && !nuevo && c.tiene_password) {
      try { const r = await api.get(`/clientes/${cliente.id}/password`); setClave(r.password); }
      catch (e: any) { toast(e.message, true); return; }
    }
    setShowPw(true);
  };
  const copiarClave = async () => {
    let v = clave;
    if (!v && !nuevo && c.tiene_password) {   // aún no cargada: traerla descifrada
      try { const r = await api.get(`/clientes/${cliente.id}/password`); v = r.password; setClave(v); }
      catch (e: any) { toast(e.message, true); return; }
    }
    if (!v) { toast("No hay clave para copiar.", true); return; }
    try { await navigator.clipboard.writeText(v); toast("Clave copiada ✓"); }
    catch { toast("No se pudo copiar.", true); }
  };
  const copiarId = (v: string) => {
    if (!v) { toast("No hay número para copiar.", true); return; }
    navigator.clipboard?.writeText(v); toast("Copiado ✓");
  };

  // --- Comparar con RUT (PDF) --------------------------------------------------
  const construirDiff = (p: any): RutDiff[] => {
    const out: RutDiff[] = [];
    const add = (label: string, actual: string | undefined, prop: string | undefined, apply: (o: Cliente) => Cliente) => {
      const a = (actual || "").trim(), pr = (prop || "").trim();
      if (pr && pr !== a) out.push({ label, actual: a, propuesto: pr, apply, check: true });
    };
    // Alta desde RUT: en un cliente NUEVO se traen también la identidad (tipo de
    // contribuyente y Número ID), que en la edición de un cliente existente se
    // omiten a propósito (no se re-teclea el NIT). Van PRIMERO para que la razón
    // social lea el tipo ya resuelto.
    if (nuevo) {
      const cp: "Jur" | "Nat" | "" = p.tipo_contribuyente === "Jur" ? "Jur" : p.tipo_contribuyente === "Nat" ? "Nat" : "";
      if (cp) {
        const docDe = (pd: string, cur: string) => cp === "Jur" ? "NT" : (pd || (cur === "NT" ? "CC" : cur));
        add("Tipo de contribuyente",
          c.tipo_contribuyente === "Jur" ? "Jurídica" : "Natural",
          cp === "Jur" ? "Jurídica" : "Natural",
          (o) => ({ ...o, tipo_contribuyente: cp, tipo_documento: docDe(p.tipo_documento, o.tipo_documento) }));
      }
      add("Número ID", c.num_id, p.num_id, (o) => ({ ...o, num_id: p.num_id }));
    }
    add("Razón social", c.razon_social, p.razon_social, (o) => ({ ...o, razon_social: p.razon_social, nombre: o.tipo_contribuyente === "Jur" ? p.razon_social : o.nombre }));
    add("Sigla", c.sigla, p.sigla, (o) => ({ ...o, sigla: p.sigla }));
    // Persona natural: tipo de documento (25) y nombres (31-34).
    // En alta, el tipo de documento ya lo fija el renglón "Tipo de contribuyente".
    if (!nuevo) add("Tipo de documento", c.tipo_documento, p.tipo_documento, (o) => ({ ...o, tipo_documento: p.tipo_documento }));
    add("Primer apellido", c.primer_apellido, p.primer_apellido, (o) => ({ ...o, primer_apellido: p.primer_apellido }));
    add("Segundo apellido", c.segundo_apellido, p.segundo_apellido, (o) => ({ ...o, segundo_apellido: p.segundo_apellido }));
    add("Primer nombre", c.primer_nombre, p.primer_nombre, (o) => ({ ...o, primer_nombre: p.primer_nombre }));
    add("Otros nombres", c.otros_nombres, p.otros_nombres, (o) => ({ ...o, otros_nombres: p.otros_nombres }));
    add("CIIU principal", c.actividad_ciiu_principal, p.actividad_ciiu_principal,
      (o) => conDomicilioIca({ ...o, actividad_ciiu_principal: p.actividad_ciiu_principal }, o.municipio_dane, p.actividad_ciiu_principal, true));
    add("CIIU secundaria", c.actividad_ciiu_secundaria, p.actividad_ciiu_secundaria, (o) => ({ ...o, actividad_ciiu_secundaria: p.actividad_ciiu_secundaria }));
    if (p.municipio_dane && p.municipio_dane !== c.municipio_dane) {
      out.push({ label: "Municipio (DANE)", actual: c.municipio_dane || "", propuesto: `${p.municipio_dane}${p.departamento_dane ? " · " + deptoNombre(p.departamento_dane) : ""}`, check: true,
        apply: (o) => conDomicilioIca({ ...o, municipio_dane: p.municipio_dane, departamento_dane: p.departamento_dane || o.departamento_dane }, p.municipio_dane, o.actividad_ciiu_principal || p.actividad_ciiu_principal, true) });
    }
    add("Dirección", c.direccion, p.direccion, (o) => ({ ...o, direccion: p.direccion }));
    add("Email", c.email, p.email, (o) => ({ ...o, email: p.email }));
    add("Teléfono", c.telefono, p.telefono, (o) => ({ ...o, telefono: p.telefono }));
    const rl = p.representante || {};
    add("Tipo doc. RL", c.representante_tipo_documento, rl.tipo_documento, (o) => ({ ...o, representante_tipo_documento: rl.tipo_documento }));
    add("Número doc. RL", c.representante_num_id, rl.num_id, (o) => ({ ...o, representante_num_id: rl.num_id }));
    add("Código Rep. (RUT 98)", c.representante_codigo, rl.codigo, (o) => ({ ...o, representante_codigo: rl.codigo }));
    add("Nombre del RL", c.representante_nombre, rl.nombre, (o) => ({ ...o, representante_nombre: rl.nombre }));
    add("RL ejerce desde", c.representante_desde, rl.desde, (o) => ({ ...o, representante_desde: rl.desde }));
    add("Código Seccional (RUT 12)", c.seccional_codigo, p.seccional_codigo, (o) => ({ ...o, seccional_codigo: p.seccional_codigo }));
    // Contador / Revisor fiscal: empatar el nombre del RUT con un responsable de la firma.
    const nombreDe = (id: number | null) => resp.find((r) => r.id === id)?.nombre || "(ninguno)";
    // Firma: el nombre del RUT se empata con un responsable de la firma; si ninguno
    // empata, se guarda como nombre libre (externo), sin FK (contador/revisor ajeno).
    const firmaDiff = (label: string, nombreRut: string | undefined, actualId: number | null, nomActual: string, idKey: keyof Cliente, nomKey: keyof Cliente) => {
      if (!nombreRut) return;
      const actual = actualId ? nombreDe(actualId) : (nomActual || "(ninguno)");
      const id = matchResponsable(nombreRut, resp);
      if (id) {
        if (id !== actualId)
          out.push({ label, actual, propuesto: `${nombreDe(id)}  (RUT: ${nombreRut})`, check: true,
            apply: (o) => ({ ...o, [idKey]: id, [nomKey]: "" }) as Cliente });
      } else if (nombreRut.trim().toLowerCase() !== (nomActual || "").trim().toLowerCase()) {
        // Externo: no está en la firma; se registra el nombre tal cual.
        out.push({ label, actual, propuesto: `${nombreRut}  (externo)`, check: true,
          apply: (o) => ({ ...o, [idKey]: null, [nomKey]: nombreRut }) as Cliente });
      }
    };
    const cont = p.contador || {}, rev = p.revisor || {};
    firmaDiff("Firma Contador", cont.nombre, c.firma_contador_id, c.contador_nombre, "firma_contador_id", "contador_nombre");
    add("Contador · tarjeta prof.", c.contador_tarjeta, cont.tarjeta, (o) => ({ ...o, contador_tarjeta: cont.tarjeta }));
    add("Contador · nombramiento", c.contador_desde, cont.desde, (o) => ({ ...o, contador_desde: cont.desde }));
    firmaDiff("Firma Revisor Fiscal", rev.nombre, c.firma_revisor_id, c.revisor_nombre, "firma_revisor_id", "revisor_nombre");
    add("Revisor fiscal · tarjeta prof.", c.revisor_tarjeta, rev.tarjeta, (o) => ({ ...o, revisor_tarjeta: rev.tarjeta }));
    add("Revisor fiscal · nombramiento", c.revisor_desde, rev.desde, (o) => ({ ...o, revisor_desde: rev.desde }));
    const codes: string[] = p.responsabilidades || [];
    if (codes.length) {
      const act = (c.responsabilidades || []).map((x) => x.codigo);
      if (JSON.stringify([...act].sort()) !== JSON.stringify([...codes].sort())) {
        const objs = codes.map((cd) => ({ codigo: cd, descripcion: respsCat.find((r) => r.codigo === cd)?.descripcion || "" }));
        out.push({ label: "Responsabilidades (RUT 53)", actual: act.join(", ") || "(ninguna)", propuesto: codes.join(", "), check: true, apply: (o) => ({ ...o, responsabilidades: objs }) });
      }
      // Régimen y Periodicidad IVA derivados de las responsabilidades del RUT:
      //  · con 47 (RST) => Régimen "Simple" + IVA "Anual";  · sin 47 => "Ordinario".
      const rst = codes.includes("47");
      const regProp = rst ? "Simple" : "Ordinario";
      add("Régimen (según RUT 53)", c.regimen, regProp, (o) => ({ ...o, regimen: regProp }));
      if (rst) add("Periodicidad IVA (RST)", c.periodicidad_iva, "Anual", (o) => ({ ...o, periodicidad_iva: "Anual" }));
    }
    return out;
  };
  const procesarRut = async (traer: () => Promise<any>) => {
    setRutCargando(true);
    try {
      const p = await traer();
      // Alta desde RUT: si el NIT leído ya está en el maestro, no se crea un
      // duplicado (el backend lo rechaza con 409). Se ofrece abrir ese cliente.
      if (nuevo && p.num_id && buscarPorNit) {
        const ex = buscarPorNit(p.num_id);
        if (ex) {
          const r = await confirmar({
            titulo: "Ese cliente ya existe",
            mensaje: `El NIT ${p.num_id} ya está registrado como «${ex.nombre}». ¿Abrir su ficha (ahí puedes compararla con el RUT) en vez de crear uno nuevo?`,
            confirmar: "Abrir ficha", cancelar: "Seguir aquí",
          });
          if (r === "si") onGo?.(ex.id);
          return;   // el NIT es único: no se arma el diff para no intentar un alta que fallaría
        }
      }
      setRutNit({ leido: p.num_id || "", coincide: nuevo || !p.num_id || p.num_id === c.num_id });
      const items = construirDiff(p);
      setRutItems(items);
      if (!items.length) toast("El RUT coincide con la ficha: sin diferencias.");
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (/reconoci|escane|formato del RUT/i.test(msg)) {
        await confirmar({
          titulo: "No se pudo leer el RUT",
          mensaje: "El archivo parece un PDF escaneado (una imagen), no el RUT digital. "
            + "Descárgalo del portal de la DIAN en PDF (con texto) y vuelve a intentarlo.",
          confirmar: "Entendido", soloAceptar: true,
        });
      } else {
        await confirmar({ titulo: "Error al leer el RUT", mensaje: msg || "No se pudo procesar el archivo.", confirmar: "Entendido", soloAceptar: true });
      }
    }
    finally { setRutCargando(false); }
  };
  // Usa NUESTRO explorador (modo archivo, solo PDF) arrancando en la carpeta de
  // trabajo del cliente. El backend lee el PDF elegido y lo compara con la ficha.
  const compararRut = () => {
    if (rutCargando) return;
    explorarNativo({
      modo: "archivo", exts: ["pdf"], inicio: (c.ruta_trabajo || "").trim(),
      pick: (ruta) => procesarRut(() => api.get(`/clientes/rut/parse-path?path=${encodeURIComponent(ruta)}`)),
    });
  };
  const aplicarRut = () => {
    const nuevo = { ...(rutItems || []).filter((it) => it.check).reduce((acc, it) => it.apply(acc), c), rut_actualizado: hoyISO() };
    setC(nuevo);
    setRutItems(null); setRutNit(null);
    // Las obligaciones DIAN NO se tocan aquí: se revisan a mano con "Revisar
    // obligaciones" (pestaña Obligaciones). Nada cambia en silencio.
    toast(`Cambios aplicados. Revisa las obligaciones y pulsa «${!cliente.id ? "Crear" : "Guardar cambios"}».`);
  };
  const colsRut: Column<RutDiff>[] = [
    { key: "check", label: "", width: "40px", align: "center", value: (it) => (it.check ? "1" : "0"),
      render: (it) => it.info
        ? <span title="No se puede aplicar; solo aviso" style={{ color: "#E8A020" }}><Icon name="info" size={15} /></span>
        : <input type="checkbox" checked={it.check} onMouseDown={(e) => e.stopPropagation()} onChange={(e) => setRutItems((arr) => (arr || []).map((x) => x === it ? { ...x, check: e.target.checked } : x))} style={{ width: 16, height: 16, accentColor: "var(--primary)" }} /> },
    { key: "label", label: "Campo", width: "170px", value: (it) => it.label, render: (it) => <b>{it.label}</b> },
    { key: "actual", label: "En la ficha", value: (it) => it.actual || "", render: (it) => <span className="cell-dash">{it.actual || "—"}</span> },
    { key: "propuesto", label: "En el RUT", value: (it) => it.propuesto || "", render: (it) => <span style={{ color: it.info ? "#E8A020" : "var(--primary)" }}>{it.propuesto}</span> },
  ];
  // Selector NATIVO de Windows (reemplaza el Explorador propio). El backend guarda las
  // rutas en forma portable (%OneDrive%) y las expande en cada equipo al leerlas.
  const explorarNativo = async (o: { modo: "carpeta" | "archivo"; key?: keyof Cliente; inicio?: string; exts?: string[]; pick?: (ruta: string) => void | Promise<void> }) => {
    try {
      const ruta = o.modo === "carpeta" ? await pickFolder() : await pickFile({ exts: o.exts, dir: o.inicio });
      if (!ruta) return;                 // canceló el diálogo
      if (o.pick) { await o.pick(ruta); return; }
      if (o.key) set(o.key, ruta);
    } catch (e: any) { toast(e?.message || "No se pudo abrir el selector", true); }
  };

  const guardarRaw = async (): Promise<boolean> => {
    if (c.email_responsable_cliente && !emailOk(c.email_responsable_cliente)) {
      setTab("gestion"); toast("El email del responsable del cliente no es válido", true); return false;
    }
    if (c.email && !emailOk(c.email)) { setTab("ident"); toast("El email del cliente no es válido", true); return false; }
    try {
      const body: any = { ...c, nombre: nombreFinal };
      // Campos numéricos vacíos -> null (el backend no parsea "" como decimal).
      body.servicios = (c.servicios || []).map((s) => ({
        ...s,
        valor_servicio: s.valor_servicio === "" ? null : s.valor_servicio,
        pct_comision: s.pct_comision === "" ? null : s.pct_comision,
      }));
      if (claveTouched) body.password = clave;
      delete body.dv; delete body.tiene_password; delete body.id;
      if (nuevo) {
        const r: any = await api.post("/clientes", body);
        baseTs.current = r?.actualizado_at || "";
      } else {
        const r: any = await api.put(`/clientes/${cliente.id}?base=${encodeURIComponent(baseTs.current || "")}`, body);
        baseTs.current = r?.actualizado_at || "";   // nueva base para un 2º guardado desde la misma ficha
      }
      return true;
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (/fue modificado/i.test(msg)) {   // conflicto de concurrencia (409)
        const r = await confirmar({
          titulo: "Conflicto al guardar", peligro: true,
          mensaje: msg + " Si recargas, verás los datos actuales y perderás lo que escribiste sin guardar.",
          confirmar: "Recargar ficha", cancelar: "Seguir editando",
        });
        if (r === "si") {
          try { const fresh: any = await api.get(`/clientes/${cliente.id}`); setC(fresh); baseTs.current = fresh?.actualizado_at || ""; }
          catch (ex: any) { toast(ex.message, true); }
        }
      } else { toast(msg, true); }
      return false;
    }
  };
  const guardar = async () => { if (await guardarRaw()) { toast("Guardado ✓"); onSaved(); } };
  const cambiado = () => JSON.stringify(c) !== JSON.stringify(cliente) || claveTouched;
  const navegar = async (id?: number | null) => {
    if (id == null || !onGo) return;
    if (cambiado()) {
      const res = await confirmar({ titulo: "Cambios sin guardar", mensaje: "Tienes cambios sin guardar en esta ficha. ¿Qué deseas hacer antes de pasar al otro registro?", confirmar: "Guardar y continuar", descartar: "Descartar", cancelar: "Cancelar" });
      if (res === "cancelar") return;
      if (res === "si") { if (!(await guardarRaw())) return; reload?.(); }
    }
    onGo(id);
  };
  const borrar = async () => {
    if ((await confirmar({ titulo: "Eliminar cliente", mensaje: `Se eliminará a "${nombreFinal}" del maestro de clientes. Esta acción no se puede deshacer.`, peligro: true, confirmar: "Eliminar" })) !== "si") return;
    try { await api.del(`/clientes/${cliente.id}`); toast("Eliminado"); onSaved(); }
    catch (e: any) { toast(e.message, true); }
  };

  // Select de responsables (reutilizable para impuestos/financiero).
  const RSel = (label: string, value: number | null, key: keyof Cliente, disabled?: boolean) => (
    <div className="f"><label>{label}</label>
      <RespCombo value={value} options={resp} disabled={disabled} onChange={(id) => set(key, id)} />
    </div>
  );
  // Firma del Contador / Revisor: responsable de la firma (idKey) o nombre libre
  // externo (nomKey); son excluyentes, por eso al fijar uno se limpia el otro.
  const FSel = (label: string, idVal: number | null, idKey: keyof Cliente, nomVal: string, nomKey: keyof Cliente, disabled?: boolean) => (
    <div className="f"><label>{label}</label>
      <FirmaCombo id={idVal} nombre={nomVal} options={resp} disabled={disabled}
        onChange={(id, nom) => setC((o) => ({ ...o, [idKey]: id, [nomKey]: nom }))} />
    </div>
  );

  return (
    <Modal
      size="lg"
      icon="clientes"
      portal
      minimized={min}
      onMinimize={() => setMin(true)}
      onRestore={() => setMin(false)}
      title={nuevo ? "Nuevo cliente" : `Editando - ${nombreFinal}  ·  ${c.tipo_documento} ${c.num_id}${calcDV(c.num_id) ? "-" + calcDV(c.num_id) : ""}`}
      onClose={onClose}
      onPrev={!nuevo && prevId != null ? () => navegar(prevId) : undefined}
      onNext={!nuevo && nextId != null ? () => navegar(nextId) : undefined}
      onSave={guardar} saveLabel={nuevo ? "Crear" : "Guardar cambios"} saveIcon={nuevo ? "check" : "save"}
      extraActions={<>
        {!nuevo && puedeEliminar && <button className="mh-act danger" onClick={borrar} aria-label="Eliminar"><Icon name="trash" size={18} /><span className="mh-tip">Eliminar</span></button>}
        <button className="mh-act" onClick={() => compararRut()} disabled={rutCargando} aria-label="Comparar con RUT"><Icon name="upload" size={18} /><span className="mh-tip">Comparar con RUT</span></button>
      </>}
      avisoTone={c.rut_actualizado ? "info" : "warn"}
      aviso={rutCargando ? "Leyendo el RUT…" : (c.rut_actualizado ? `RUT comparado: ${fmtFecha(c.rut_actualizado)}` : "Nunca comparado con RUT")}
    >
      <form autoComplete="off" onSubmit={(e) => e.preventDefault()}>
      {/* Señuelos ocultos: absorben el autocompletado del navegador (Edge/Chrome). */}
      <div aria-hidden style={{ position: "absolute", height: 0, width: 0, overflow: "hidden" }}>
        <input type="text" name="usuario-decoy" tabIndex={-1} autoComplete="username" />
        <input type="password" name="clave-decoy" tabIndex={-1} autoComplete="new-password" />
      </div>
      <div className="ficha-layout">
        <nav className="ficha-nav">
          {TABS.filter(([k]) => (esSuper || k !== "comercial") && (puede("claves.ver") || k !== "claves")).map(([k, l]) => (
            <button key={k} type="button" className={"ficha-nav-item" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>
              <Icon name={TAB_ICON[k]} size={16} />{l}
            </button>
          ))}
        </nav>
        <div className="ficha-content">
          {tab === "ident" && (
            <>
            <div className="fieldgroup"><h4>Identificación</h4>
              <div style={{ display: "grid", gridTemplateColumns: "148px minmax(210px,1.2fr) 190px minmax(190px,0.9fr)", gap: 14, alignItems: "start" }}>
                <div className="f"><label>Tipo de contribuyente</label><select value={c.tipo_contribuyente} onChange={(e) => setTipo(e.target.value as any)}><option value="Nat">Natural</option><option value="Jur">Jurídica</option></select></div>
                {jur
                  ? <div className="f"><label>Tipo de documento</label><input value="NT" readOnly /></div>
                  : <div className="f"><label>Tipo de documento</label><CodeSelect path="tipo-documento" items={tiposDoc.filter((t) => !["NT", "NIT"].includes((t.codigo || "").toUpperCase()))} onItems={(n) => setTiposDoc((p) => [...p, n])} value={c.tipo_documento} onChange={(v) => set("tipo_documento", v)} /></div>}
                <div className="f"><label>Número ID <span className="req">*</span></label><div className="row"><div className="pw-wrap" style={{ flex: 1 }}><input style={{ paddingRight: 34 }} value={c.num_id} onChange={(e) => set("num_id", e.target.value)} /><button type="button" className="pw-eye" title="Copiar número" onClick={() => copiarId(c.num_id)}><Icon name="copy" size={15} /></button></div><input readOnly style={{ width: 40, textAlign: "center" }} value={calcDV(c.num_id)} title="DV automático" /></div></div>
                <div className="f"><label>Grupo económico</label>
                  <CatSelect path="grupo-economico" items={gruposCat} onItems={(n) => setGruposCat((p) => [...p, n])}
                    by="descripcion" value={c.grupo || ""} onChange={(v) => set("grupo", (v as string) || "")}
                    placeholder="— Sin grupo —" />
                </div>
              </div>
              <div className="grid2" style={{ marginTop: 14 }}>
                {jur
                  ? <div className="f wide"><label>Razón social <span className="req">*</span></label><input value={c.razon_social} onChange={(e) => set("razon_social", e.target.value)} /></div>
                  : <>
                    <div className="f"><label>Primer apellido <span className="req">*</span></label><input value={c.primer_apellido} onChange={(e) => set("primer_apellido", e.target.value)} /></div>
                    <div className="f"><label>Segundo apellido</label><input value={c.segundo_apellido} onChange={(e) => set("segundo_apellido", e.target.value)} /></div>
                    <div className="f"><label>Primer nombre <span className="req">*</span></label><input value={c.primer_nombre} onChange={(e) => set("primer_nombre", e.target.value)} /></div>
                    <div className="f"><label>Otros nombres</label><input value={c.otros_nombres} onChange={(e) => set("otros_nombres", e.target.value)} /></div>
                    <div className="f wide"><label>Nombre (como se guardará)</label><input readOnly value={componer(c) || c.nombre} /></div>
                  </>}
              </div>
            </div>
            <div className="fieldgroup"><h4>Representante legal {jur ? "" : "(no aplica a Persona Natural)"}</h4>
              <div style={{ display: "grid", gridTemplateColumns: "1.5fr 0.85fr 1.8fr 0.8fr", gap: "9px 16px" }}>
                <div className="f"><label>Tipo doc. RL</label><CodeSelect path="tipo-documento" items={tiposDoc} onItems={(n) => setTiposDoc((p) => [...p, n])} value={c.representante_tipo_documento} onChange={(v) => set("representante_tipo_documento", v)} disabled={!jur} /></div>
                <div className="f"><label>Número doc. RL</label><div className="pw-wrap"><input style={{ paddingRight: 34 }} autoComplete="off" value={c.representante_num_id} disabled={!jur} onChange={(e) => set("representante_num_id", e.target.value)} /><button type="button" className="pw-eye" title="Copiar número" disabled={!jur} onClick={() => copiarId(c.representante_num_id)}><Icon name="copy" size={15} /></button></div></div>
                <div className="f"><label>Código Rep.</label><select value={c.representante_codigo} disabled={!jur} onChange={(e) => set("representante_codigo", e.target.value)}><option value="">—</option>{REP_CODES.map(([cod, desc]) => <option key={cod} value={cod}>{cod} · {desc}</option>)}</select></div>
                <div className="f"><label>Ejerce desde</label><input autoComplete="off" value={c.representante_desde} disabled={!jur} placeholder="AAAA-MM-DD" onChange={(e) => set("representante_desde", e.target.value)} /></div>
                <div className="f" style={{ gridColumn: "span 4" }}><label>Nombre del RL</label><input autoComplete="off" value={c.representante_nombre} disabled={!jur} onChange={(e) => set("representante_nombre", e.target.value)} /></div>
                {jur && c.id ? (
                  <div className="f" style={{ gridColumn: "span 4" }}><label>Firma del representante legal</label>
                    <FirmaUploader path={`/clientes/${c.id}/representante-firma`} puede={puede("clientes.editar")} nombre="la firma del representante legal" />
                  </div>
                ) : null}
              </div>
            </div>
            <div className="fieldgroup"><h4>Sigla, software y objeto social</h4>
              <div className="grid2">
                <div className="f"><label>Sigla</label><input value={c.sigla} maxLength={3} placeholder="ABC" style={{ textTransform: "uppercase" }} onChange={(e) => set("sigla", e.target.value.toUpperCase().slice(0, 3))} /></div>
                <div className="f"><label>Software utilizado</label><CatSelect path="software" items={software} onItems={(n) => setSoftware((p) => [...p, n])} value={c.software_id} onChange={(v) => set("software_id", v as number | null)} /></div>
              </div>
              <div className="f wide" style={{ marginTop: 14 }}><label>Objeto social {jur ? "" : "(no aplica a Persona Natural)"}</label><textarea rows={2} value={c.objeto_social} disabled={!jur} onChange={(e) => set("objeto_social", e.target.value)} /></div>
            </div>
            <div className="fieldgroup"><h4>Contacto y ubicación</h4>
              <div className="grid2">
                <F l="Email" v={c.email} on={(v) => set("email", v)} />
                <F l="Email alterno" v={c.email_alt} on={(v) => set("email_alt", v)} />
                <div className="f"><label>Teléfono / Celular</label><input autoComplete="off" value={fmtTel(c.telefono)} placeholder="999-9999999" onChange={(e) => set("telefono", soloDig(e.target.value))} /></div>
                <F l="Dirección (RUT)" v={c.direccion} on={(v) => set("direccion", v)} />
                <div className="f"><label>Municipio (DANE)</label><MunicipioCombo value={c.municipio_dane} onChange={(m) => setC((o) => ({ ...o, municipio_dane: m.codigo, departamento_dane: m.codigo.slice(0, 2) }))} /></div>
                <div className="f"><label>Departamento</label><input value={deptoNombre(c.departamento_dane)} readOnly placeholder="— (se toma del municipio)" /></div>
              </div>
            </div>
            </>
          )}

          {tab === "trib" && (
            <>
              <div className="fieldgroup"><h4>Clasificación tributaria</h4>
                <div style={{ display: "grid", gridTemplateColumns: "150px 100px 1fr 1fr", gap: 14 }}>
                  <div className="f"><label>Régimen</label><select value={c.regimen} onChange={(e) => set("regimen", e.target.value)}><option value="Ordinario">Ordinario</option><option value="Simple">Simple</option></select></div>
                  <div className="f"><label>Año</label><input value={c.regimen_desde ?? ""} onChange={(e) => set("regimen_desde", e.target.value ? Number(e.target.value) : null)} placeholder="AAAA" maxLength={4} /></div>
                  <div className="f"><label>Actividad económica principal (CIIU · RUT 46)</label><CiiuCombo value={c.actividad_ciiu_principal} onChange={(code) => set("actividad_ciiu_principal", code)} /></div>
                  <div className="f"><label>Actividad económica secundaria (CIIU)</label><CiiuCombo value={c.actividad_ciiu_secundaria} onChange={(code) => set("actividad_ciiu_secundaria", code)} /></div>
                </div>
              </div>
              <div className="fieldgroup"><h4>Responsabilidades (RUT casilla 53)</h4>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                  <div className="f" style={{ flex: "1 1 240px", maxWidth: 300 }}>
                    <label>Periodicidad IVA</label>
                    {tieneResp("47")
                      ? <input value="Anual (RST — se asume)" disabled />
                      : tieneResp("48")
                        ? <select value={c.periodicidad_iva === "Anual" ? "" : (c.periodicidad_iva || "")} onChange={(e) => set("periodicidad_iva", e.target.value)}>
                            <option value="">Seleccione…</option>
                            <option value="Bimestral">Bimestral</option>
                            <option value="Cuatrimestral">Cuatrimestral</option>
                          </select>
                        : <input value="No aplica (sin resp. 48/47)" disabled />}
                  </div>
                  <div className="f" style={{ flex: "0 0 160px" }}>
                    <label>Código Seccional</label>
                    <input value={c.seccional_codigo} placeholder="01" maxLength={2} onChange={(e) => set("seccional_codigo", e.target.value.replace(/\D/g, ""))} />
                  </div>
                </div>
                <div style={{ position: "relative", borderTop: "1px solid var(--line)", marginTop: 14 }}>
                  <span style={{ position: "absolute", left: 0, top: -1, width: 34, height: 2, background: "var(--gold)" }} />
                </div>
                <RespSelect value={c.responsabilidades} onChange={(v) => set("responsabilidades", v)}
                  catalogo={respsCat} onCatalogo={(n) => setRespsCat((p) => [...p, n])} onDel={quitarResp} />
              </div>
            </>
          )}

          {tab === "comercial" && (
            <div className="comercial-tab">
              <div className="fieldgroup">
                <div className="fg-head" style={{ alignItems: "center" }}><h4>Estado comercial</h4>
                  <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 12, color: "var(--ink)", whiteSpace: "nowrap" }}>Cliente desde</span>
                      <input type="month" value={c.cliente_desde || ""} max="2100-12" title="Mes/año de inicio del cliente"
                        style={{ width: 150 }} onChange={(e) => set("cliente_desde", e.target.value)} />
                    </label>
                    <Toggle color="green" label={c.estado === "Act" ? "Activo" : "Inactivo"}
                      checked={c.estado === "Act"} onChange={(v) => set("estado", v ? "Act" : "Ina")} />
                    {veConf && (
                      <Toggle label="🔒 Confidencial" checked={!!c.confidencial}
                        onChange={(v) => set("confidencial", v)}
                        title="Si está activo, SOLO los supervisores (con permiso «Ver confidenciales») verán este cliente en Maestros." />
                    )}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 260px", gap: 16, marginTop: 12 }}>
                  <div className="f"><label>Ruta Propuesta Comercial
                    <button type="button" className="lbl-ic" title="Buscar archivo…" onClick={() => explorarNativo({ modo: "archivo", key: "archivo_propuesta" })}><Icon name="folder" size={14} /></button></label>
                    <input value={c.archivo_propuesta} placeholder="ruta del archivo de propuesta…" onChange={(e) => set("archivo_propuesta", e.target.value)} />
                  </div>
                  <div className="f"><label>Emisor de la cuenta de cobro</label>
                    <select value={c.emisor_id ?? ""} onChange={(e) => set("emisor_id", e.target.value ? Number(e.target.value) : null)} title="Quién firma y emite la cuenta de cobro (CC) de este cliente">
                      <option value="">— Sin asignar —</option>
                      {emisores.map((em) => <option key={em.id} value={em.id}>{em.prefijo ? `${em.prefijo} · ${em.nombre}` : em.nombre}</option>)}
                      {c.emisor_id != null && !emisores.some((em) => em.id === c.emisor_id) && <option value={c.emisor_id}>(emisor inactivo)</option>}
                    </select>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 260px", gap: 16, marginTop: 12 }}>
                  <div className="f"><label>Contacto de cobro</label>
                    <input value={c.contacto_cobro} placeholder="Persona a la que se le cobra" onChange={(e) => set("contacto_cobro", e.target.value)} /></div>
                  <div className="f"><label>Celular de cobro</label>
                    <input value={c.celular_cobro} placeholder="Para WhatsApp (+57)" onChange={(e) => set("celular_cobro", e.target.value)} /></div>
                </div>
              </div>
              <div className="fieldgroup srv-group">
                <div className="fg-head"><h4>Servicios contratados</h4>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <Toggle label="Solo pendientes" checked={soloPend} onChange={setSoloPend} title="Ocultar los cobros ya facturados" />
                    <button className="btn primary sm" onClick={() => setNuevoSrv(true)}><Icon name="plus" size={15} />Nuevo cobro</button>
                  </div>
                </div>
                <DataGrid columns={srvCols} rows={srvVista} getKey={(r) => r.i}
                  label="Servicios contratados" scrollClass="srv-scroll" storageKey="cli-servicios"
                  searchable exportable={false} defaultTotals={["valor"]}
                  emptyLabel={srv.length ? "No hay cobros pendientes." : "Sin servicios. Usa «Nuevo cobro» para crear uno."}
                  actions={(r) => (
                    <div className="act-btns">
                      <button className="act-btn" onClick={() => setRepIdx(r.i)} title="Replicar a varios períodos" disabled={!r.s.periodo}><Icon name="copy" size={14} /></button>
                      <button className="act-btn del" onClick={() => delSrv(r.i)} title="Quitar"><Icon name="trash" size={14} /></button>
                    </div>
                  )} />
              </div>
              {repIdx !== null && (
                <ReplicarModal base={srv[repIdx]?.periodo || ""}
                  onClose={() => setRepIdx(null)}
                  onOk={(n) => { replicarSrv(repIdx, n); setRepIdx(null); }} />
              )}
              {nuevoSrv && (
                <NuevoServicioModal roles={roles} setRoles={setRoles}
                  onClose={() => setNuevoSrv(false)}
                  onOk={(s) => { addSrvObj(s); setNuevoSrv(false); }} />
              )}
            </div>
          )}

          {tab === "ica" && (
            <div className="fieldgroup srv-group"><h4>Municipios en que declara ICA</h4>
              <DataGrid columns={icaCols} rows={ica.map((m, i) => ({ m, i }))} getKey={(r) => r.i}
                label="Municipios en que declara ICA" scrollClass="srv-scroll" storageKey="cli-ica"
                exportable={false}
                toolbar={<button type="button" className="btn sm" style={{ marginLeft: "auto" }} onClick={addIca}><Icon name="plus" size={14} />Nuevo municipio</button>}
                emptyLabel="Sin municipios. Usa «Nuevo municipio» para agregar."
                actions={(r) => <button className="act-btn del" onClick={() => delIca(r.i)} title="Quitar"><Icon name="trash" size={14} /></button>} />
            </div>
          )}

          {tab === "obligaciones" && (
            <div className="fieldgroup">
              <div className="fg-head"><h4>Obligaciones del cliente</h4>
                {cliente.id && (
                  <label className="cli-complej" title="Nivel de complejidad del cliente. Modula qué tan temprano entran las etapas en el Calendario y qué controles aplican (p. ej. «Revisión socio» para Alta/Crítica). Sin clasificar = no modula.">
                    <span>Complejidad</span>
                    <select value={complej ?? ""} onChange={(e) => guardarComplej(e.target.value === "" ? null : Number(e.target.value))}>
                      <option value="">Sin clasificar</option>
                      {NIV_CLI.map((n, i) => <option key={i} value={i}>{i} · {n}</option>)}
                    </select>
                  </label>
                )}
                <span style={{ flex: 1 }} />
                <button type="button" className="btn sm" onClick={abrirRevisar} disabled={revisando}><Icon name="check-circle" size={14} />{revisando ? "Revisando…" : "Revisar obligaciones"}</button>
                <button type="button" className="btn primary sm" onClick={abrirNuevaObl}><Icon name="plus" size={15} />Nueva obligación</button>
              </div>
              <DataGrid columns={oblCols} rows={obl} getKey={(r) => r.obligacion_tipo_id ?? -1}
                label="Obligaciones del cliente" scrollClass="obl-cli-scroll" storageKey="cli-oblig"
                actionsWidth="70px" emptyLabel='Sin obligaciones. Usa "Revisar obligaciones" o "Nueva obligación".'
                actions={(r) => <button className="act-btn del" onClick={() => delObl(r)} title="Quitar"><Icon name="trash" size={15} /></button>} />

              {oblDraft && (() => {
                const t = tipoDe(oblDraft.obligacion_tipo_id);
                return (
                  <Modal title="Nueva obligación del cliente" icon="clipboard-check" size="md"
                    onClose={() => setOblDraft(null)}
                    onSave={guardarObl}>
                    <div className="obl-cli-form">
                      <label className="cq-fld"><span>Obligación (del catálogo)</span>
                        <select value={oblDraft.obligacion_tipo_id ?? ""} autoFocus onChange={(e) => setOblDraft({ obligacion_tipo_id: e.target.value ? Number(e.target.value) : null })}>
                          <option value="">— Selecciona —</option>
                          {obligTipos.filter((x) => x.activo).map((x) => <option key={x.id} value={x.id}>{x.codigo} · {x.descripcion}</option>)}
                        </select></label>
                      <div className="obl-cli-ro">
                        <div className="ro"><em>Ente</em>{t?.ente || "—"}</div>
                        <div className="ro"><em>Criterio</em>{t ? (OBL_CRIT_TXT[t.criterio] || t.criterio) : "—"}</div>
                        <div className="ro"><em>Disparador</em>{t ? (OBL_DISP_TXT[t.disparador] ?? t.disparador) : "—"}</div>
                        {t && (t.criterio === "nit1" || t.criterio === "nit2") && <>
                          <div className="ro"><em>Tamaño intervalo</em>{t.tam_intervalo}</div>
                          <div className="ro"><em>Paso (días háb.)</em>{t.paso_dias_habiles}</div>
                        </>}
                        <div className="ro"><em>Activa</em>{t ? (t.activo ? "Sí" : "No") : "—"}</div>
                      </div>
                    </div>
                  </Modal>
                );
              })()}

              {revisar && (() => {
                const filaFalta = (id: number) => { const t = tipoDe(id); return (
                  <div className="rev-row" key={id}>
                    <span className="pill">{t?.codigo || id}</span>
                    <div className="rev-desc"><b>{t?.descripcion || "—"}</b>
                      <span>{t?.ente || "DIAN"} · {t ? (OBL_CRIT_TXT[t.criterio] || t.criterio) : ""}{t?.disparador ? " · " + (OBL_DISP_TXT[t.disparador] ?? t.disparador) : ""}</span></div>
                    <button className="btn add sm" onClick={() => agregarFaltante(id)}><Icon name="plus" size={14} />Agregar</button>
                  </div>
                ); };
                const filaSobra = (id: number) => { const t = tipoDe(id); return (
                  <div className="rev-row old" key={id}>
                    <span className="pill">{t?.codigo || id}</span>
                    <div className="rev-desc"><b>{t?.descripcion || "—"}</b><span>ya no aplica según el RUT</span></div>
                    <button className="btn del2 sm" onClick={() => quitarSobrante(id)}><Icon name="trash" size={14} />Quitar…</button>
                  </div>
                ); };
                const nada = !revisar.faltan.length && !revisar.sobran.length;
                return (
                  <Modal title="Revisar obligaciones DIAN" sub={nombreFinal} icon="check-circle" size="md"
                    onClose={() => setRevisar(null)}
                    aviso={<>Los cambios entran a la grilla; recuerda <b>Guardar cambios</b>.</>}
                    onSave={revisar.faltan.length > 0 ? agregarTodasFaltantes : undefined}
                    saveLabel="Agregar faltantes" saveIcon="plus">
                    {nada
                      ? <div className="rev-ok"><Icon name="check-circle" size={18} />Las obligaciones DIAN están al día.</div>
                      : <>
                        {revisar.faltan.length > 0 && <div className="rev-sec">
                          <div className="rev-h add"><Icon name="plus" size={14} />Faltan · se agregarían<span className="n">{revisar.faltan.length}</span><span className="sp" />
                            <button className="btn add sm" onClick={agregarTodasFaltantes}><Icon name="plus" size={14} />Agregar todas</button></div>
                          {revisar.faltan.map(filaFalta)}
                        </div>}
                        {revisar.sobran.length > 0 && <div className="rev-sec">
                          <div className="rev-h del"><Icon name="trash" size={14} />Sobran · revisar antes de quitar<span className="n">{revisar.sobran.length}</span><span className="sp" />
                            <button className="btn del2 sm" onClick={quitarTodasSobrantes}><Icon name="trash" size={14} />Quitar todas…</button></div>
                          {revisar.sobran.map(filaSobra)}
                          <p className="rev-note">Quitar pide confirmación: puede ser una obligación puesta a mano a propósito. Las manuales (no DIAN) nunca se listan aquí.</p>
                        </div>}
                      </>}
                  </Modal>
                );
              })()}
            </div>
          )}

          {tab === "claves" && (
            <div className="claves-tab">
              <div className="fieldgroup srv-group"><h4>Claves y portales</h4>
                {!cliente.id
                  ? <div className="empty" style={{ padding: 16 }}>Guarda el cliente primero para agregar sus claves.</div>
                  : <DataGrid columns={claveCols} rows={claves} getKey={(k) => k.id}
                      label="Claves y portales" scrollClass="srv-scroll" storageKey="cli-claves"
                      searchable exportable={false}
                      toolbar={puede("claves.crear") ? <button type="button" className="btn sm" style={{ marginLeft: "auto" }} onClick={() => setClaveEdit("new")}><Icon name="plus" size={14} />Nueva clave</button> : undefined}
                      emptyLabel={puede("claves.crear") ? 'Sin claves. Usa «Nueva clave» para agregar.' : 'Sin claves.'}
                      actions={(k) => (
                        <div className="act-btns">
                          {puede("claves.editar") && <button className="act-btn" onClick={() => setClaveEdit(k)} title="Editar"><Icon name="edit" size={14} /></button>}
                          {puede("claves.eliminar") && <button className="act-btn del" onClick={() => borrarClave(k)} title="Eliminar"><Icon name="trash" size={14} /></button>}
                        </div>
                      )} />}
              </div>
            </div>
          )}

          {tab === "gestion" && (
            <>
              <div className="fieldgroup"><h4>Responsables de la firma</h4>
                <div className="grid2">
                  {RSel("Responsable Impuestos", c.responsable_impuestos_id, "responsable_impuestos_id")}
                  {RSel("Coordinador Impuestos", c.coordinador_impuestos_id, "coordinador_impuestos_id")}
                  {RSel("Responsable Financiero", c.responsable_financiero_id, "responsable_financiero_id")}
                  {RSel("Coordinador Financiero", c.coordinador_financiero_id, "coordinador_financiero_id")}
                  {RSel("Responsable del Registro", c.responsable_registro_id, "responsable_registro_id")}
                </div>
              </div>
              <div className="fieldgroup"><h4>Contador y Revisor fiscal {jur ? "(tarjeta y nombramiento del RUT)" : "(no aplica a Persona Natural)"}</h4>
                <div className="firma-row">
                  {FSel("Firma Contador", c.firma_contador_id, "firma_contador_id", c.contador_nombre, "contador_nombre", !jur)}
                  <div className="f"><label>Tarjeta prof.</label><input value={c.contador_tarjeta} disabled={!jur} onChange={(e) => set("contador_tarjeta", e.target.value)} /></div>
                  <div className="f"><label>Nombramiento</label><input value={c.contador_desde} disabled={!jur} placeholder="AAAA-MM-DD" onChange={(e) => set("contador_desde", e.target.value)} /></div>
                </div>
                <div className="firma-row" style={{ marginTop: 14 }}>
                  {FSel("Firma Revisor Fiscal", c.firma_revisor_id, "firma_revisor_id", c.revisor_nombre, "revisor_nombre", !jur)}
                  <div className="f"><label>Tarjeta prof.</label><input value={c.revisor_tarjeta} disabled={!jur} onChange={(e) => set("revisor_tarjeta", e.target.value)} /></div>
                  <div className="f"><label>Nombramiento</label><input value={c.revisor_desde} disabled={!jur} placeholder="AAAA-MM-DD" onChange={(e) => set("revisor_desde", e.target.value)} /></div>
                </div>
              </div>
              <div className="fieldgroup"><h4>Responsable del cliente (contacto)</h4>
                <div className="grid2">
                  <F l="Responsable del Cliente" v={c.responsable_cliente} on={(v) => set("responsable_cliente", v)} />
                  <div className="f"><label>Email Responsable Cliente</label>
                    <input type="email" value={c.email_responsable_cliente} onChange={(e) => set("email_responsable_cliente", e.target.value)}
                      className={c.email_responsable_cliente && !emailOk(c.email_responsable_cliente) ? "inp-err" : ""} />
                    {c.email_responsable_cliente && !emailOk(c.email_responsable_cliente) && <span className="fld-err">Email no válido</span>}
                  </div>
                </div>
              </div>
              <div className="fieldgroup"><h4>Portal DIAN y ruta de trabajo</h4>
                <div className="grid2">
                  <div className="f"><label>Clave del portal DIAN (cifrada)</label>
                    <div className="pw-wrap">
                      <input style={{ paddingRight: 58 }} type={showPw ? "text" : "password"} name="clave-portal-cyc" autoComplete="new-password" value={clave} placeholder={c.tiene_password ? "••••••" : ""} onChange={(e) => { setClave(e.target.value); setClaveTouched(true); }} />
                      <div className="pw-acts">
                        <button type="button" className="pw-eye" title={showPw ? "Ocultar" : "Ver clave"} onClick={verOcultarClave}><Icon name={showPw ? "eye-off" : "eye"} size={16} /></button>
                        <button type="button" className="pw-eye" title="Copiar clave" onClick={copiarClave}><Icon name="copy" size={15} /></button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="f wide" style={{ marginTop: 12 }}><label>Ruta de trabajo del cliente</label>
                  <div className="filebox"><input value={c.ruta_trabajo} placeholder="carpeta de trabajo…" onChange={(e) => set("ruta_trabajo", e.target.value)} /><button type="button" className="btn sm" title="Buscar carpeta" onClick={() => explorarNativo({ modo: "carpeta", key: "ruta_trabajo" })}><Icon name="folder" size={14} />Examinar…</button></div>
                </div>
                <div className="f wide" style={{ marginTop: 12 }}><label>Archivo base (Generador)</label>
                  <div className="filebox"><input value={c.ruta_generador} placeholder="archivo base del cliente (Generador de Mvto Contable)…" onChange={(e) => set("ruta_generador", e.target.value)} /><button type="button" className="btn sm" title="Buscar archivo" onClick={() => explorarNativo({ modo: "archivo", key: "ruta_generador", inicio: c.ruta_trabajo })}><Icon name="folder" size={14} />Examinar…</button></div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      </form>
      {claveEdit && (
        <ClaveModal portales={portalesCat} setPortales={setPortalesCat}
          clave={claveEdit === "new" ? null : claveEdit}
          getClave={claveEdit !== "new" && (claveEdit as ClienteClave).tiene_clave
            ? () => api.get(`/clientes/${cliente.id}/claves/${(claveEdit as ClienteClave).id}/revelar`).then((r: any) => r.clave || "")
            : undefined}
          onClose={() => setClaveEdit(null)}
          onOk={async (payload) => {
            try {
              if (claveEdit === "new") await api.post(`/clientes/${cliente.id}/claves`, payload);
              else await api.put(`/clientes/${cliente.id}/claves/${(claveEdit as ClienteClave).id}?base=${encodeURIComponent((claveEdit as any).actualizado_at || "")}`, payload);
              setClaveEdit(null); cargarClaves(); toast("Guardada ✓");
            } catch (e: any) { toast(e.message, true); }
          }} />
      )}
      {rutItems !== null && (
        <Modal title="Conciliación con el RUT" icon="file" size="md"
               onClose={() => { setRutItems(null); setRutNit(null); }}
               extraActions={rutItems.length > 0 ? (
                 <button className="mh-act" aria-label="Marcar/Desmarcar todos"
                   onClick={() => setRutItems((arr) => { const t = !(arr || []).filter((y) => !y.info).every((y) => y.check); return (arr || []).map((x) => x.info ? x : { ...x, check: t }); })}>
                   <Icon name="check-circle" size={18} /><span className="mh-tip">Marcar/Desmarcar todos</span></button>
               ) : undefined}
               onSave={rutItems.length > 0 ? aplicarRut : undefined}
               canSave={rutItems.some((it) => it.check)}
               saveLabel={`Aplicar ${rutItems.filter((it) => it.check).length} cambios`} saveIcon="check"
               avisoTone={rutNit && !rutNit.coincide ? "err" : rutItems.length === 0 ? "ok" : "info"}
               aviso={rutNit && !rutNit.coincide
                 ? `El NIT del RUT (${rutNit.leido}) no coincide con el de la ficha (${c.num_id}). Verifica que sea el RUT correcto.`
                 : rutItems.length === 0
                   ? "El RUT coincide con la ficha; no hay cambios por aplicar."
                   : `${rutItems.filter((it) => it.check).length} cambio(s) a aplicar · se traen a la ficha; luego «${nuevo ? "Crear" : "Guardar cambios"}».`}>
          {rutItems.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", color: "var(--ink-2)" }}>No hay diferencias entre el RUT y la ficha. ✓</div>
          ) : (
            <>
              <DataGrid columns={colsRut} rows={rutItems} getKey={(it) => it.label} label="Conciliación"
                storageKey="cli-rut-conc" scrollClass="modal-grid" searchable={false} exportable={false} />
            </>
          )}
        </Modal>
      )}
    </Modal>
  );
}

function F({ l, v, on }: { l: string; v: string; on: (v: string) => void }) {
  return <div className="f"><label>{l}</label><input autoComplete="off" value={v} onChange={(e) => on(e.target.value)} /></div>;
}

/** Responsabilidades DIAN (RUT 53): se cargan desde el RUT (que la DIAN ya valida),
 *  y también se pueden agregar a mano desde el catálogo (con "+" para crear una nueva).
 *  Permite quitar una fila por si hay que corregir. */
function RespSelect({ value, onChange, catalogo, onCatalogo, onDel }: {
  value: { codigo: string; descripcion: string }[];
  onChange: (v: { codigo: string; descripcion: string }[]) => void;
  catalogo: { codigo: string; descripcion: string }[];
  onCatalogo: (n: { codigo: string; descripcion: string }) => void;
  onDel?: (codigo: string) => void;     // si se pasa, maneja el quitar (con confirmación)
}) {
  const [adding, setAdding] = useState(false);
  const del = (codigo: string) => onChange((value || []).filter((v) => v.codigo !== codigo));
  const agregar = (cod: string) => {
    if (!cod || (value || []).some((v) => v.codigo === cod)) return;
    const desc = catalogo.find((x) => x.codigo === cod)?.descripcion || "";
    onChange([...(value || []), { codigo: cod, descripcion: desc }]);
  };
  const respCols: Column<{ codigo: string; descripcion: string }>[] = [
    { key: "codigo", label: "Código", sortable: true, filterable: true, width: "100px", align: "center", value: (r) => r.codigo, render: (r) => <span className="pill">{r.codigo}</span> },
    { key: "descripcion", label: "Descripción", sortable: true, filterable: true, value: (r) => r.descripcion, render: (r) => r.descripcion },
  ];
  const nuevaBtn = adding
    ? <div style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 340, marginLeft: "auto" }}>
        <div style={{ flex: 1 }}><CodeSelect path="responsabilidad" items={catalogo} onItems={onCatalogo}
          value={null} onChange={(cod) => { agregar(cod); setAdding(false); }} placeholder="Elige la responsabilidad…" maxCod={5} /></div>
        <button type="button" className="icon-btn" title="Cancelar" onClick={() => setAdding(false)}><Icon name="x" size={15} /></button>
      </div>
    : <button type="button" className="btn sm" style={{ marginLeft: "auto" }} onClick={() => setAdding(true)}><Icon name="plus" size={14} />Nueva responsabilidad</button>;
  return (
    <div style={{ marginTop: 12 }}>
      <DataGrid columns={respCols} rows={value || []} getKey={(r) => r.codigo}
        label="Responsabilidades (RUT casilla 53)" scrollClass="srv-scroll" storageKey="cli-resp"
        searchable exportable={false} toolbar={nuevaBtn}
        emptyLabel="Sin responsabilidades (se cargan al «Comparar con RUT» o agrégalas con «Nueva responsabilidad»)"
        actions={(r) => <button type="button" className="act-btn del" title="Quitar" onClick={() => (onDel ? onDel(r.codigo) : del(r.codigo))}><Icon name="trash" size={14} /></button>} />
    </div>
  );
}
