import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Icon, useToast, useConfirm } from "../ui";

/**
 * Carga/Reemplaza/Quita la imagen de una firma (del firmante o del representante
 * legal), con vista previa. El archivo se elige con el **diálogo nativo de Windows**
 * (`/sistema/seleccionar-archivos`): el backend lee la ruta elegida, valida (PNG/JPG
 * ≤500KB) y la guarda como data URI. La firma la leen otras apps (p. ej. Estados
 * Financieros) para estamparla en el PDF.
 *
 * `path` = endpoint de la firma, p. ej. `/responsables/5/firma` o
 * `/clientes/5/representante-firma`. `puede` = quien administra (carga/quita).
 */
export function FirmaUploader({ path, puede, nombre = "firma" }: {
  path: string;
  puede: boolean;
  nombre?: string;         // para los avisos ("la firma del representante legal", etc.)
}) {
  const toast = useToast();
  const confirmar = useConfirm();
  const [firma, setFirma] = useState("");
  const [busy, setBusy] = useState(false);
  const vivo = useRef(true);

  const recargar = async () => {
    try {
      const r = await api.get(path);
      if (vivo.current) setFirma(r?.firma || "");
    } catch { /* la ficha ya muestra el error de carga */ }
  };
  useEffect(() => {
    vivo.current = true;
    recargar();
    return () => { vivo.current = false; };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  const cargar = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const sel = await api.get(
        "/sistema/seleccionar-archivos?multiple=false"
        + "&titulo=" + encodeURIComponent(`Elige la imagen de ${nombre} (PNG o JPG)`)
        + "&filtro=" + encodeURIComponent("Imágenes (PNG, JPG)|*.png;*.jpg;*.jpeg"));
      const ruta: string | undefined = sel?.paths?.[0];
      if (!ruta) return;                 // canceló el diálogo
      await api.put(path, { ruta });
      await recargar();
      toast("Firma guardada ✓");
    } catch (e: any) {
      toast(e?.message || "No se pudo cargar la firma", true);
    } finally {
      if (vivo.current) setBusy(false);
    }
  };

  const quitar = async () => {
    const r = await confirmar({
      titulo: "Quitar firma",
      mensaje: `¿Quitar ${nombre}? Esta imagen se usa para estampar los PDF.`,
      confirmar: "Quitar", peligro: true,
    });
    if (r !== "si") return;
    setBusy(true);
    try {
      await api.put(path, {});          // vacío = quitar
      await recargar();
      toast("Firma quitada");
    } catch (e: any) {
      toast(e?.message || "No se pudo quitar la firma", true);
    } finally {
      if (vivo.current) setBusy(false);
    }
  };

  return (
    <div className="firma-up">
      <div className="firma-prev">
        {firma
          ? <img src={firma} alt="Firma" />
          : <span className="firma-empty"><Icon name="image" size={22} /></span>}
      </div>
      {puede && (
        <div className="firma-acts">
          <button type="button" className="btn sm" onClick={cargar} disabled={busy}>
            <Icon name="upload" size={14} /> {firma ? "Reemplazar" : "Cargar"}
          </button>
          {firma && (
            <button type="button" className="btn sm danger" onClick={quitar} disabled={busy}>
              <Icon name="trash" size={14} /> Quitar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
