// Selector NATIVO de Windows (estándar de las apps de la firma, decisión de Renzo
// 29-nov-2026): reemplaza el Explorador propio en HTML. El diálogo se abre en el
// equipo donde corre el backend (Maestros es local por-equipo). Devuelve "" si el
// usuario cancela. El campo de ruta sigue siendo editable a mano.
import { api } from "../api";

/** Diálogo nativo para elegir una CARPETA. "" si cancela. */
export async function pickFolder(): Promise<string> {
  const r = await api.get("/sistema/seleccionar-carpeta");
  return (r?.path || "").trim();
}

/** Diálogo nativo para elegir UN archivo. "" si cancela.
 *  `exts` sin punto (p. ej. ["pdf","xlsx"]) arma el filtro del diálogo. */
export async function pickFile(opts: { exts?: string[]; dir?: string; titulo?: string } = {}): Promise<string> {
  let url = "/sistema/seleccionar-archivos?multiple=false";
  if (opts.dir) url += "&dir=" + encodeURIComponent(opts.dir);
  if (opts.titulo) url += "&titulo=" + encodeURIComponent(opts.titulo);
  if (opts.exts && opts.exts.length) {
    const pat = opts.exts.map((e) => "*." + e.replace(/^\./, "")).join(";");
    url += "&filtro=" + encodeURIComponent(`Archivos (${pat})|${pat}`);
  }
  const r = await api.get(url);
  return (r?.paths?.[0] || "").trim();
}
