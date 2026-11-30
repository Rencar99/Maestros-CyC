"""Validación de la imagen de firma de los firmantes (data URI base64).

La firma vive como **data URI base64 en TEXT**, igual que ``usuario.foto`` y
``emisor.firma`` (convención de Maestros; no bytea). Una sola columna: el MIME
va dentro del propio data URI. La consumen otras apps (p. ej. Estados
Financieros lee ``usuario.firma`` / ``cliente.representante_firma`` y la estampa
en el PDF): cortan el prefijo ``data:...;base64,`` y decodifican.
"""
from __future__ import annotations

import base64
import binascii
import re
from pathlib import Path
from typing import Optional

from fastapi import HTTPException
from pydantic import BaseModel

# PNG (ideal, con transparencia) o JPG. El tipo va en el data URI.
_RE_FIRMA = re.compile(r"^data:image/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$")
_MAX_BYTES = 500 * 1024   # 500 KB de imagen (tras decodificar el base64)
_EXT_OK = {".png", ".jpg", ".jpeg"}


class FirmaIn(BaseModel):
    """Cuerpo de los endpoints de firma. Se puede mandar ``ruta`` (archivo elegido en
    el diálogo nativo de Windows; el backend lo lee) o ``firma`` (data URI directo).
    Ambos vacíos / ``None`` = quitar la firma."""
    firma: Optional[str] = None
    ruta: Optional[str] = None


def validar_firma(valor: Optional[str]) -> str:
    """Normaliza/valida una firma. Devuelve el data URI limpio, o ``""`` si se
    quita. Lanza 400/413 si no es una imagen PNG/JPG válida o pesa de más."""
    s = (valor or "").strip()
    if not s:
        return ""                      # quitar la firma
    m = _RE_FIRMA.match(s)
    if not m:
        raise HTTPException(400, "La firma debe ser una imagen PNG o JPG (data URI base64).")
    b64 = re.sub(r"\s+", "", m.group(2))
    try:
        crudo = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "La imagen de la firma está corrupta (base64 inválido).")
    if not crudo:
        raise HTTPException(400, "La imagen de la firma está vacía.")
    if len(crudo) > _MAX_BYTES:
        kb = len(crudo) // 1024
        raise HTTPException(413, f"La firma pesa {kb} KB; el máximo son 500 KB.")
    # Re-emite el data URI normalizado (jpg→jpeg, sin espacios en el base64).
    tipo = "jpeg" if m.group(1) in ("jpg", "jpeg") else "png"
    return f"data:image/{tipo};base64,{b64}"


def firma_desde_ruta(ruta: Optional[str]) -> str:
    """Lee una imagen de disco (ruta elegida en el diálogo nativo) y la devuelve como
    data URI base64 validado. ``""`` si no hay ruta. El diálogo corre en el equipo del
    backend (Maestros es local por-equipo), así que la ruta es de ESE equipo."""
    p = (ruta or "").strip()
    if not p:
        return ""
    path = Path(p)
    ext = path.suffix.lower()
    if ext not in _EXT_OK:
        raise HTTPException(400, "La firma debe ser una imagen PNG o JPG.")
    if not path.is_file():
        raise HTTPException(400, "No se encontró el archivo de firma seleccionado.")
    try:
        if path.stat().st_size > _MAX_BYTES:
            raise HTTPException(413, f"La firma pesa {path.stat().st_size // 1024} KB; el máximo son 500 KB.")
        crudo = path.read_bytes()
    except HTTPException:
        raise
    except OSError:
        raise HTTPException(400, "No se pudo leer el archivo de firma.")
    tipo = "jpeg" if ext in (".jpg", ".jpeg") else "png"
    return validar_firma(f"data:image/{tipo};base64,{base64.b64encode(crudo).decode()}")


def resolver_firma(data: "FirmaIn") -> str:
    """Firma final a guardar: desde ``ruta`` (diálogo nativo) si viene; si no, desde el
    data URI ``firma``. Vacío en ambos = quitar."""
    if (data.ruta or "").strip():
        return firma_desde_ruta(data.ruta)
    return validar_firma(data.firma)
