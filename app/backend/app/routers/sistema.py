"""Sistema: explorador de archivos/carpetas del equipo (nuestro propio selector,
servido por el backend), rutas portables (%OneDrive%) y auto-actualización.

El selector nativo de Windows se retiró: la UI usa el componente Explorador
(``/sistema/explorar``), consistente y con el mismo look de la app.
"""
from __future__ import annotations

import base64
import os
import subprocess
import threading
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException

from ..config import (EXPLORADOR_RAIZ, INSTALL_ROOT, VERSION,
                     hay_actualizacion, resolver_instalador)
from ..deps import get_current_user

router = APIRouter(prefix="/api/sistema", tags=["sistema"])

# Diálogo nativo de Windows para elegir archivos/carpetas (estándar de las apps de la
# firma, decisión de Renzo 29-nov-2026). Se abre en el equipo del backend → sirve porque
# Maestros es local por-equipo. Un lock evita abrir dos diálogos con doble clic.
# folderpicker.exe (IFileOpenDialog, el mismo del Explorador) vive junto a run.py.
_picker_lock = threading.Lock()
_PICKER = Path(__file__).resolve().parents[2] / "folderpicker.exe"


@router.get("/seleccionar-carpeta")
def seleccionar_carpeta(_u=Depends(get_current_user)):
    """Diálogo NATIVO de Windows (IFileOpenDialog) para elegir una carpeta; devuelve
    ``{"path": "..."}`` (vacío si cancela). Sin consola (app de ventana)."""
    if os.name != "nt":
        raise HTTPException(400, "El selector nativo solo corre en Windows.")
    if not _PICKER.is_file():
        raise HTTPException(500, "No se encontró el selector de carpeta (folderpicker.exe).")
    if not _picker_lock.acquire(blocking=False):
        return {"path": ""}   # ya hay un diálogo abierto
    try:
        res = subprocess.run([str(_PICKER)], capture_output=True, text=True,
                             timeout=300, creationflags=0x08000000)  # CREATE_NO_WINDOW
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"No se pudo abrir el selector de carpeta: {exc}")
    finally:
        _picker_lock.release()
    return {"path": (res.stdout or "").strip()}


@router.get("/seleccionar-archivos")
def seleccionar_archivos(dir: str = "", titulo: str = "", filtro: str = "",
                         multiple: bool = False, _u=Depends(get_current_user)):
    """Diálogo NATIVO de Windows para elegir uno o varios archivos; devuelve las rutas
    absolutas (``{"paths": [...]}``, vacío si cancela). Sin consola (ventana oculta).
    El form invisible TopMost se trae al frente para que el diálogo no quede detrás del
    navegador."""
    if os.name != "nt":
        raise HTTPException(400, "El selector nativo solo corre en Windows.")
    if not _picker_lock.acquire(blocking=False):
        return {"paths": []}   # ya hay un diálogo abierto
    init = (dir or "").replace("'", "''")
    ps = "\n".join([
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -AssemblyName System.Drawing",
        "$sig = @'",
        '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
        '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
        '[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);',
        '[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();',
        '[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);',
        '[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);',
        "'@",
        "$W = Add-Type -MemberDefinition $sig -Name Fg -Namespace Native -PassThru",
        "$o = New-Object System.Windows.Forms.Form",
        "$o.TopMost = $true; $o.StartPosition = 'CenterScreen'",
        "$o.Size = New-Object System.Drawing.Size(1,1); $o.Opacity = 0; $o.ShowInTaskbar = $false",
        "$o.Add_Shown({",
        "  $fg = $W::GetForegroundWindow()",
        "  $tid = $W::GetWindowThreadProcessId($fg, [IntPtr]::Zero)",
        "  $cur = $W::GetCurrentThreadId()",
        "  [void]$W::AttachThreadInput($tid, $cur, $true)",
        "  [void]$W::SetForegroundWindow($o.Handle)",
        "  [void]$W::BringWindowToTop($o.Handle)",
        "  [void]$W::AttachThreadInput($tid, $cur, $false)",
        "})",
        "$o.Show(); [System.Windows.Forms.Application]::DoEvents()",
        "$d = New-Object System.Windows.Forms.OpenFileDialog",
        f"$d.Multiselect = ${'true' if multiple else 'false'}",
        "$d.Title = '{}'".format((titulo or "Selecciona el archivo").replace("'", "''")),
        *(["$d.Filter = '{}'".format(filtro.replace("'", "''"))] if filtro else []),
        f"$d.InitialDirectory = '{init}'",
        "$r = $d.ShowDialog($o)",
        "$o.Close()",
        'if ($r -eq [System.Windows.Forms.DialogResult]::OK) { $d.FileNames -join "`n" }',
    ])
    b64 = base64.b64encode(ps.encode("utf-16-le")).decode()
    flags = 0x08000000   # CREATE_NO_WINDOW
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-EncodedCommand", b64],
            capture_output=True, text=True, encoding="utf-8", timeout=300, creationflags=flags)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"No se pudo abrir el selector de archivos: {exc}")
    finally:
        _picker_lock.release()
    paths = [p.strip() for p in (res.stdout or "").splitlines() if p.strip()]
    return {"paths": paths}


@router.get("/actualizacion")
def actualizacion(_u=Depends(get_current_user)):
    """¿Este equipo está atrás del instalador compartido? La App lo consulta al
    arrancar para avisar (estilo Windows Update) y ofrecer actualizarse."""
    hay, disp = hay_actualizacion()
    return {"actual": VERSION, "disponible": disp, "hay": hay}


@router.post("/actualizar")
def actualizar(_u=Depends(get_current_user)):
    """Lanza el actualizador del instalador compartido contra ESTA instalación.
    Corre ``actualizar.ps1`` en SILENCIO (ventana oculta, sin 'pause'): detiene
    este backend, copia el código nuevo y lo RELANZA. Se lanza desapegado (con
    ventana oculta sobrevive a que nos maten) y con 2 s de respiro para que esta
    respuesta 200 alcance a volver; la App sondea /health y recarga sola."""
    hay, disp = hay_actualizacion()
    if not hay:
        raise HTTPException(409, "Ya estás en la última versión.")
    inst_dir, _ = resolver_instalador()   # la MISMA carpeta que trajo la versión nueva
    ps1 = Path(inst_dir) / "actualizar.ps1"
    if not inst_dir or not ps1.is_file():
        raise HTTPException(404, f"No se encontró el actualizador en '{inst_dir}'.")
    if os.name != "nt":
        raise HTTPException(400, "La actualización automática solo corre en Windows.")
    ps1_q = str(ps1).replace("'", "''")
    root_q = str(INSTALL_ROOT).replace("'", "''")
    psc = f"Start-Sleep -Seconds 2; & '{ps1_q}' -Destino '{root_q}'"
    try:
        subprocess.Popen(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
             "-WindowStyle", "Hidden", "-Command", psc],
            cwd=str(inst_dir),
            creationflags=0x08000000)  # CREATE_NO_WINDOW (silencioso; sobrevive a que nos maten)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"No se pudo lanzar el actualizador: {exc}")
    return {"ok": True, "version": disp}


def _ruta_portable(abs_path: str) -> str:
    """Si la ruta está bajo OneDrive, la devuelve como ``%OneDriveCommercial%\\<rel>``
    (o ``%OneDrive%``), portable entre equipos; si no, la deja tal cual. Idempotente:
    si ya trae un token ``%...%`` no la toca."""
    ruta = (abs_path or "").strip()
    if not ruta or ruta.startswith("%"):
        return ruta
    for var in ("OneDriveCommercial", "OneDrive"):
        base = (os.environ.get(var) or "").rstrip("\\/")
        if base and ruta.lower().startswith(base.lower()):
            return f"%{var}%" + ruta[len(base):]
    return ruta


@router.get("/ruta-portable")
def ruta_portable(ruta: str = "", _u=Depends(get_current_user)):
    """Convierte una ruta ABSOLUTA a su forma PORTABLE (token %OneDrive%), para
    guardarla y que cada equipo la resuelva con su propia variable de OneDrive."""
    return {"ruta": _ruta_portable(ruta)}


# El Explorador HTML propio (endpoint /explorar + su UI) se RETIRÓ el 29-nov-2026:
# el estándar de la firma es el diálogo NATIVO de Windows (seleccionar-carpeta /
# seleccionar-archivos, arriba). EXPLORADOR_RAIZ queda como `dir` inicial sugerido.
