"""Modelos de datos (SQLModel) de los Maestros compartidos de la firma.

Esquema Postgres destino: ``maestros`` (search_path). Tablas:
  · Catálogos editables: ``RolServicio``, ``Software``.
  · ``Usuario``  — Responsables de la firma (internos que inician sesión y externos).
  · ``Cliente``  — catálogo ancho de clientes/contribuyentes, con hijas:
        ``ClienteServicio``     (N servicios comerciales por cliente),
        ``ClienteMunicipioIca`` (N municipios donde declara ICA).

Regla de la firma: la clave del portal DIAN se guarda cifrada (Fernet) en
``Cliente.password_enc`` y NUNCA se devuelve en las lecturas.
"""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import JSON, Column, ForeignKey, Integer, Numeric, UniqueConstraint
from sqlmodel import Field, SQLModel


# ============================================================ Catálogos editables
class RolServicio(SQLModel, table=True):
    """Tipos de servicio que presta la firma (lista editable desde la app)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True


class Entidad(SQLModel, table=True):
    """Entidades / entes de control (DIAN, UGPP, Superintendencias, Hacienda…).
    Alimenta el Calendario y el campo Ente de las Obligaciones."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nombre: str = Field(index=True, unique=True)
    sigla: str = ""
    activo: bool = True


class Emisor(SQLModel, table=True):
    """Persona que emite y firma las cuentas de cobro a nombre de la firma
    (p. ej. 'MB' = María Bernarda). Cada emisor lleva su propio consecutivo."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nombre: str = Field(index=True, unique=True)
    cedula: str = ""
    direccion: str = ""
    celular: str = ""
    prefijo: str = ""                  # iniciales para el N° de la cuenta (ej. "MB")
    consecutivo: int = 0               # último número usado; el siguiente = consecutivo + 1
    nota_383: bool = False             # incluir la nota del art. 383 ET en la cuenta de cobro
    firma: str = ""                    # imagen de la firma (data URI base64) para la cuenta de cobro
    activo: bool = True


class Parametro(SQLModel, table=True):
    """Parámetros de configuración de la firma (clave-valor). P. ej. los datos de
    pago que salen en las cuentas de cobro (cobro_banco, cobro_numero_cuenta…)."""

    clave: str = Field(primary_key=True)
    valor: str = ""


class Software(SQLModel, table=True):
    """Software contable/administrativo utilizado por los clientes (lista editable)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True


class ObligacionTipo(SQLModel, table=True):
    """Registro único de obligaciones para el calendario de la firma.

    Cubre tanto las obligaciones DIAN que se derivan del perfil del cliente
    (``origen='dian'``: IVA, retención, renta, exógena…) como las 'otras
    obligaciones' que la firma marca por cliente (``origen='manual'``:
    superintendencias, nómina electrónica, PILA…). El vencimiento se calcula
    con la tabla ``PlazoVencimiento`` según ``digitos_nit``.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True
    codigo: str = ""               # clave estable p.ej. "IVA_BIM", "RETEFUENTE", "SUPERSOCIEDADES"
    ente: str = ""                 # DIAN | Supersociedades | Supersalud | UGPP (PILA) | ...
    periodicidad: str = ""         # Mensual | Bimestral | Trimestral | Cuatrimestral | Semestral | Anual
    digitos_nit: int = 1           # (compat) nº de últimos dígitos; ver 'criterio'
    criterio: str = "nit1"         # cómo vence: nit1 | nit2 | fijo | grupo | municipio
    origen: str = "manual"         # "dian" (auto-derivada del perfil) | "manual" (pestaña Otras Obligaciones)
    disparador: str = ""           # QUÉ la activa (anclaje estable, no depende del código).
    #   Fuente de verdad: obligaciones_dian.aplica_disparador() + seed.OBLIGACIONES_CANON.
    #   DIAN activos (13): renta_jur | renta_nat | renta_gc | retencion | inc | iva_bim |
    #   iva_cuat | iva_anual | rst_anual | rst_anticipo | exogena_jn | exogena_gc | beneficiarios
    #   (reteiva: catálogo histórico, obligación INACTIVA — se liquida en el 350 de retención).
    # --- Parámetros de generación (tabla compartida con Calendario) ---
    # Maestros es dueño de escritura de tam_intervalo / paso_dias_habiles (se editan aquí);
    # modo_generacion es de Calendario: se mapea para preservarlo, NO se edita en Maestros.
    modo_generacion: str = "auto_dian"   # (Calendario) secuencia | fija | auto_dian
    paso_dias_habiles: int = 1            # días hábiles que avanza por grupo
    tam_intervalo: int = 0               # tamaño del intervalo de NIT por grupo (nit2: de a 2, 5…)
    # Agrupación visual en el Calendario (columna compartida, ya poblada por Calendario).
    # Maestros la deja elegir al crear/editar la obligación.
    familia: str = "otras"               # dian | super | municipal | nomina | otras
    # --- Pago (lo LEE el Calendario para el hito de verificación del pago con el 490) ---
    # Maestros es dueño de estos campos (se editan en el catálogo).
    genera_pago: bool = False            # ¿puede generar un pago a verificar? (retención, IVA, renta, consumo, ICA/ReteICA)
    formulario_pago: str = ""            # formulario DIAN que paga, para cruzar el 490 (350/300/110/210/315…); vacío = municipal/sin 490
    # Plazo de pago FATAL contado desde el VENCIMIENTO (no la presentación), con consecuencia
    # grave si no se paga. Lo LEE el Calendario para calcular la fecha límite y alertar.
    plazo_pago_fatal_num: int = 0        # 0 = sin plazo fatal
    plazo_pago_fatal_unidad: str = ""    # "dias" | "meses"
    consecuencia_impago: str = ""        # "ineficacia" | "exclusion_rst" | "" (solo intereses)


class ObligacionEtapa(SQLModel, table=True):
    """Plantilla de ETAPAS/SUBTAREAS de una obligación, con vencimiento ANTERIOR
    al de la obligación (p. ej. EXOG: preparar data, Formato 1001, 1002…).

    Maestros es DUEÑO de esta plantilla (catálogo); el Calendario la materializa
    por cliente (``clienteobligacionetapa``) y lleva el avance por período
    (``etapacumplimiento``) — esas dos tablas las crea y gobierna el Calendario.
    ``dias_antes`` son días HÁBILES antes del vencimiento de la obligación; el
    Calendario deriva la fecha con su motor de hábiles + festivos.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    obligacion_tipo_id: Optional[int] = Field(default=None, foreign_key="obligaciontipo.id", index=True)
    orden: int = 0
    nombre: str = ""                 # "Preparar la data", "Formato 1001"
    codigo: str = ""                 # clave corta opcional ("1001", "1002")
    dias_antes: int = 0              # días HÁBILES antes del vencimiento de la obligación
    activa: bool = True
    nota: str = ""
    # Gate por complejidad: la etapa SOLO aplica si el nivel del cliente para esa
    # obligación ≥ nivel_min (0 = aplica siempre). El Calendario lo LEE por
    # ``origen_etapa_id`` al materializar. Ej.: "Revisión socio" con nivel_min=5
    # (solo clientes Alta/Crítica). Maestros es dueño de escritura (editor de Etapas).
    nivel_min: int = 0


class Cargo(SQLModel, table=True):
    """Cargos de la firma (lista editable desde Catálogos)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True


class GrupoEconomico(SQLModel, table=True):
    """Grupos económicos para agrupar clientes de un mismo dueño (lista editable)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True


class Portal(SQLModel, table=True):
    """Portales/entidades donde el cliente tiene credenciales (lista editable):
    DIAN, Cámara de Comercio, Alcaldía, banco, Escritorio Remoto, etc."""

    id: Optional[int] = Field(default=None, primary_key=True)
    descripcion: str = Field(index=True, unique=True)
    activo: bool = True


class TipoDocumento(SQLModel, table=True):
    """Catálogo de tipos de documento de la DIAN (referencia general)."""

    codigo: str = Field(primary_key=True)      # CC, NT, CE, PA, ...
    descripcion: str
    orden: int = 0                             # para conservar el orden de la DIAN


class Responsabilidad(SQLModel, table=True):
    """Catálogo de responsabilidades del RUT (casilla 53), editable/general."""

    codigo: str = Field(primary_key=True)      # 07, 09, 48, ...
    descripcion: str
    orden: int = 0


class FormaCobro(SQLModel, table=True):
    """Catálogo de formas de cobro de un servicio (editable desde Catálogos)."""

    codigo: str = Field(primary_key=True)      # Fa, CC, Ma, ...
    descripcion: str                           # Factura, Cuenta de cobro, Mandato
    orden: int = 0


# ==================================================== Roles y permisos (RBAC)
class Rol(SQLModel, table=True):
    """Rol de acceso. ``sistema`` = no editable/borrable (ej. Super Usuario)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nombre: str = Field(index=True, unique=True)
    sistema: bool = False           # rol de sistema (Super): todos los permisos
    orden: int = 0
    activo: bool = True


class Permiso(SQLModel, table=True):
    """Catálogo de permisos, llave ``seccion.accion`` (sembrado desde código)."""

    clave: str = Field(primary_key=True)       # "clientes.editar"
    seccion: str = ""                          # "clientes"
    accion: str = ""                           # "editar"
    etiqueta: str = ""                         # "Editar"
    orden: int = 0
    # Auto-registro de permisos (HANDOFF_RBAC_autoregistro.md): `app` = qué app es
    # DUEÑA de esta clave (la registra y la hace cumplir); `activo`=False = deprecada
    # (la app la retiró; se muestra tachada, no se borra para no perder asignaciones).
    app: str = "maestros"
    activo: bool = True


class RolPermiso(SQLModel, table=True):
    """Qué permisos tiene cada rol (N:N)."""

    rol_id: int = Field(primary_key=True)
    permiso_clave: str = Field(primary_key=True)


class Municipio(SQLModel, table=True):
    """Catálogo de municipios (DANE). ``codigo`` de 5 dígitos; el departamento
    se deriva del prefijo de 2 dígitos. Referencia con búsqueda en la ficha."""

    codigo: str = Field(primary_key=True)      # 5 dígitos DANE
    nombre: str = Field(index=True)
    departamento: str = ""                     # nombre del departamento


class Ciiu(SQLModel, table=True):
    """Catálogo CIIU (clasificación de actividades económicas de la DIAN).

    ``codigo`` es la clave (4 dígitos). Se busca por código o por nombre para
    llenar ``cliente.actividad_ciiu_*`` y el CIIU de cada municipio ICA; el
    nombre se resuelve por lookup (no se duplica en el cliente)."""

    codigo: str = Field(primary_key=True)      # 4 dígitos
    descripcion: str = Field(index=True)


# ============================================================ Responsables
class Usuario(SQLModel, table=True):
    """Responsable de la firma.

    ``tipo`` distingue **interno** (empleado que accede al aplicativo) de
    **externo** (colaborador que no inicia sesión). ``cargo`` aplica solo a
    internos. Solo los internos tienen ``usuario``/``password_hash``; en los
    externos ``usuario`` va NULL (por eso es opcional y único-si-existe).
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    tipo: str = "Int"              # "Int" (interno) | "Ext" (externo)
    nombre: str
    cedula: str = ""
    tarjeta_profesional: str = ""
    # 1-Profesional | 2-Postgrado | 3-Maestría | 4-Doctorado | 5-Otros
    formacion_academica: int = 1
    formacion_nombre: str = ""      # título/nombre (ej. "Contador Público")
    apodo: str = ""                 # abreviatura/iniciales (ej. "LAR"), 3 caracteres
    email_corporativo: str = ""

    # Acceso (solo internos inician sesión)
    usuario: Optional[str] = Field(default=None, index=True, unique=True)  # login
    password_hash: str = ""        # hash Argon2 (para autenticar)
    password_enc: str = ""         # clave cifrada (Fernet, reversible) para que el superusuario la vea
    rol: str = "usuario"           # "admin" | "usuario" (compat; ver rol_id)
    rol_id: Optional[int] = None   # FK a Rol (RBAC); NULL = usar fallback por `rol`
    activo: bool = True
    debe_cambiar: bool = True      # forzar cambio de contraseña al primer ingreso
    foto: str = ""                 # data URI base64 (opcional)
    firma: str = ""                # imagen de la firma del firmante (data URI base64) para estampar en PDFs (la leen otras apps, p.ej. Estados Financieros)
    cargo: str = ""                # solo Tipo interno
    telefono: str = ""
    # Correo propio para enviar (Graph delegado): su cuenta M365 conectada + refresh token cifrado (Fernet).
    correo_cuenta: str = ""
    correo_token_enc: str = ""
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    # Concurrencia optimista (editado por dos personas a la vez): marca de tiempo
    # y autor del último guardado; la ficha manda la base con ?base=.
    actualizado_at: Optional[datetime] = None
    actualizado_por: str = ""


class Formulario(SQLModel, table=True):
    """Catálogo de formularios DIAN cuyos borradores se presentan (350, etc.).

    ``codigo_calendario`` es la llave estable para enlazar a futuro con la
    obligación del Calendario. La autorización para presentar borradores es por
    usuario Y por formulario (ver ``UsuarioFormulario``)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nombre: str = Field(index=True, unique=True)            # "Formulario 350 (Rete Renta)"
    numero: str = ""                                        # "350" — número DIAN (lo que trae el 490 para validar el pago)
    codigo_calendario: str = Field(default="", index=True)  # "Rete_Renta"
    activo: bool = True


class UsuarioFormulario(SQLModel, table=True):
    """Matriz de autorización: el usuario puede PRESENTAR borradores del
    formulario. La presencia de la fila = autorizado. Super siempre puede (no
    necesita fila)."""

    usuario_id: int = Field(foreign_key="usuario.id", primary_key=True)
    formulario_id: int = Field(foreign_key="formulario.id", primary_key=True)


# ============================================================ Clientes
class Cliente(SQLModel, table=True):
    """Catálogo ancho de clientes/contribuyentes (fuente única de la firma)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    # Confidencial: solo lo ven usuarios con permiso "clientes.ver_confidencial" (y Super).
    confidencial: bool = Field(default=False, index=True)

    # --- Identificación ---
    tipo_contribuyente: str        # "Nat" | "Jur"
    tipo_documento: str = "CC"     # Jur → "NT"
    num_id: str = Field(index=True, unique=True)   # sin dígito de verificación
    dv: Optional[int] = None       # dígito de verificación (lo calcula el sistema)
    sigla: str = ""                # sigla/acrónimo del cliente (máx. 3 caracteres)
    nombre: str                    # display; en Nat se ARMA desde los componentes
    razon_social: str = ""         # solo Jur (RUT casilla 35); Jur: nombre = razon_social
    # Nat: la fuente de verdad son estos 4 componentes (RUT 31-34); nombre se deriva.
    primer_apellido: str = ""      # solo Nat (RUT 31)
    segundo_apellido: str = ""     # (32)
    primer_nombre: str = ""        # (33)
    otros_nombres: str = ""        # (34)
    software_id: Optional[int] = Field(default=None, foreign_key="software.id")
    emisor_id: Optional[int] = Field(default=None, foreign_key="emisor.id")   # emisor de la cuenta de cobro
    logo: str = ""                 # logo del cliente (data URI base64, opcional)
    objeto_social: str = ""        # objeto social del cliente (texto largo)

    # --- Representante legal (solo Jur) ---
    representante_tipo_documento: str = ""
    representante_num_id: str = ""
    representante_nombre: str = ""
    representante_desde: str = ""   # RUT casilla 99: fecha inicio ejercicio (AAAA-MM-DD)
    representante_codigo: str = ""  # RUT casilla 98: código de representación (01..21, 99)
    representante_firma: str = ""   # imagen de la firma del representante legal (data URI base64) para estampar en PDFs

    # --- Contador y Revisor fiscal declarados en el RUT (Hoja 5) ---
    contador_nombre: str = ""
    contador_tarjeta: str = ""
    contador_desde: str = ""        # fecha de nombramiento
    revisor_nombre: str = ""
    revisor_tarjeta: str = ""
    revisor_desde: str = ""         # fecha de nombramiento

    # --- Contacto / Ubicación ---
    email: str = ""
    email_alt: str = ""
    telefono: str = ""
    direccion: str = ""            # RUT casilla 41
    departamento_dane: str = ""    # código DANE
    municipio_dane: str = ""       # código DANE

    # --- Clasificación tributaria ---
    regimen: str = "Ordinario"     # "Ordinario" (110/210) | "Simple" (RST → 260)
    regimen_desde: Optional[int] = None    # año a partir del cual está en ese régimen
    seccional_codigo: str = ""     # RUT casilla 12: administración / seccional DIAN (01, 02…)
    actividad_ciiu_principal: str = ""     # RUT casilla 46
    actividad_ciiu_secundaria: str = ""
    responsabilidades: list = Field(default_factory=list, sa_column=Column(JSON))  # RUT 53
    periodicidad_iva: str = ""     # "Bimestral" | "Cuatrimestral" | "Anual" (resp. 48; RST=Anual)
    responsable_iva: Optional[bool] = None
    # DERIVADO del RUT: lo calcula un disparador desde `responsabilidades`
    # (07 o 23, los mismos códigos del Liquidador 350). No se llena a mano y lo
    # que llegue en este campo desde afuera se ignora. Ver
    # `db._agente_retenedor_derivado`.
    agente_retenedor: Optional[bool] = None
    facturador_electronico: Optional[bool] = None
    gran_contribuyente: Optional[bool] = None

    # --- Portal DIAN (secreto) ---
    password_enc: str = ""         # clave del portal, cifrada (Fernet)
    clave_actualizada_at: Optional[datetime] = None

    # --- Comercial ---
    estado: str = "Act"            # "Act" | "Ina"
    cliente_desde: str = ""        # "AAAA-MM": mes/año desde que es cliente de la firma

    # --- Gestión interna (firma) ---
    responsable_impuestos_id: Optional[int] = Field(default=None, foreign_key="usuario.id")           # Responsable Impuestos
    coordinador_impuestos_id: Optional[int] = Field(default=None, foreign_key="usuario.id")           # 2ª persona (coordinador)
    responsable_financiero_id: Optional[int] = Field(default=None, foreign_key="usuario.id")
    coordinador_financiero_id: Optional[int] = Field(default=None, foreign_key="usuario.id")          # 2ª persona (coordinador)
    responsable_registro_id: Optional[int] = Field(default=None, foreign_key="usuario.id")            # Responsable del Registro
    firma_contador_id: Optional[int] = Field(default=None, foreign_key="usuario.id")
    firma_revisor_id: Optional[int] = Field(default=None, foreign_key="usuario.id")
    responsable_cliente: str = ""              # persona de contacto del lado del cliente
    email_responsable_cliente: str = ""
    contacto_cobro: str = ""                   # persona a la que se le cobra (nombre; Comercial)
    celular_cobro: str = ""                    # celular del contacto de cobro (para WhatsApp)
    grupo: str = ""
    notas: str = ""
    archivo_propuesta: str = ""    # ruta al archivo de la propuesta (una por cliente)
    ruta_trabajo: str = ""         # carpeta de trabajo del cliente (la leen otros aplicativos)
    ruta_generador: str = ""       # archivo base (Generador de Mvto Contable) del cliente; guardado con token %OneDriveCommercial% (portable entre equipos; ver sistema/_ruta_portable)

    # --- Trazabilidad / Auditoría ---
    rut_actualizado: str = ""      # fecha YYYY-MM-DD de la última toma del RUT
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    creado_por: str = ""
    actualizado_at: Optional[datetime] = None
    actualizado_por: str = ""


class ClienteServicio(SQLModel, table=True):
    """Servicio comercial contratado por un cliente (N por cliente)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    rol_servicio_id: Optional[int] = Field(default=None, foreign_key="rolservicio.id")
    forma_facturacion: str = "Fa"  # "Fa" (factura) | "CC" (cuenta de cobro)
    periodicidad: str = "Mes"      # (obsoleto) se conserva por compatibilidad; ya no se usa
    periodo: str = ""              # "AAAA-MM" — período concreto que se cobra
    facturacion_id: Optional[int] = None  # cabecera donde se facturó (None = pendiente)
    valor_servicio: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(14, 2)))
    vendedor: str = ""             # texto libre
    pct_comision: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(6, 3)))
    nota: str = ""
    archivo_propuesta: str = ""    # ruta a archivo (botón "ubicar archivo")
    ruta_trabajo: str = ""         # ruta a carpeta (botón "ubicar carpeta")
    creado_at: datetime = Field(default_factory=datetime.utcnow)


class ClienteMunicipioIca(SQLModel, table=True):
    """Municipio donde el cliente declara ICA (N por cliente)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    municipio_dane: str = ""       # código DANE del municipio (opcional)
    municipio: str = ""            # nombre del municipio
    ciiu: str = ""                 # actividad (CIIU) que declara ICA allí
    # Obligaciones municipales autónomas (las LEE el Calendario para generar por municipio):
    hace_ica: bool = False           # declara ICA en el municipio (ICA_MUN)
    hace_reteica: bool = False       # practica ReteICA (RETEICA_MUN)
    hace_autoreteica: bool = False   # es autorretenedor de ICA (AUTORETEICA_MUN)
    exogena_distrital: bool = False  # ¿presenta exógena distrital en ese municipio? (EXOG_MUN)
    creado_at: datetime = Field(default_factory=datetime.utcnow)


class ClienteObligacion(SQLModel, table=True):
    """Otra obligación de reportar información a un ente de control (N por cliente)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    obligacion_tipo_id: Optional[int] = Field(default=None, foreign_key="obligaciontipo.id")
    periodicidad: str = "Mensual"   # "Mensual" | "Trimestral" | "Semestral" | "Anual"
    desde: str = ""                 # "AAAA-MM": mes/año desde que se adquiere la obligación
    observaciones: str = ""
    creado_at: datetime = Field(default_factory=datetime.utcnow)


class ClienteComplejidad(SQLModel, table=True):
    """Nivel de complejidad (0..6) del cliente por obligación, para que el Calendario
    module los ``dias_antes`` de las etapas (más complejo → etapas más tempranas → el
    Coordinador arma el calendario de entrega a los Responsables).

    TABLA PROPIA a propósito (NO columna en ``ClienteObligacion``): el guardado por-cliente
    borra+reinserta ClienteObligacion, y hay instalados VIEJOS escribiendo esta misma BD;
    una columna allí se borraría en silencio. Aquí nadie la toca salvo su dueño (Maestros).

    Grano = cliente × obligación:
      · ``obligacion_tipo_id`` NULL   → BASE del cliente (UNA por cliente; lo que siembra el Excel).
      · ``obligacion_tipo_id`` NOT NULL → OVERRIDE por obligación (fase fina; hoy vacío).
    Resolver (lo aplica el Calendario): ``override(c,t) ?? base(c) ?? sin clasificar``.
    Fila AUSENTE = sin clasificar (≠ nivel 0, que es "No aplica" CLASIFICADO: factor 1.0).
    La ref a ``obligaciontipo`` es SOFT (sin FK) para no romper el borrado de obligaciones de
    los instalados viejos; el borrado de cliente CASCADEA (los viejos borran hijas por tupla
    fija y no conocen esta tabla). La unicidad de la BASE la fuerza un índice PARCIAL en db.py
    (un UNIQUE normal no sirve: Postgres trata los NULL como distintos)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(sa_column=Column(
        Integer, ForeignKey("cliente.id", ondelete="CASCADE"), nullable=False, index=True))
    obligacion_tipo_id: Optional[int] = Field(default=None, index=True)  # NULL = base del cliente
    nivel: int = 0                                                       # 0..6 (0 = "No aplica")
    actualizado_at: datetime = Field(default_factory=datetime.utcnow)
    actualizado_por: str = ""
    __table_args__ = (UniqueConstraint("cliente_id", "obligacion_tipo_id",
                                       name="uq_clicomplej_pair"),)


class ClienteCarpeta(SQLModel, table=True):
    """Referencia ESTABLE a una carpeta del cliente en la nube (OneDrive de la firma),
    por ``drive_id`` + ``item_id`` de Microsoft Graph. Reemplaza, para abrir archivos,
    a las rutas de disco (que NO son portables entre equipos de colaboradores). Tipada:
    un cliente puede tener varias (trabajo, facturas de venta, …). Convive con
    ``cliente.ruta_trabajo`` (fallback y fuente de migración)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    tipo: str = Field(default="trabajo", index=True)   # "trabajo" | "facturas_venta" | …
    drive_id: str = ""
    item_id: str = ""
    nombre: str = ""                                   # nombre de la carpeta (para mostrar)
    actualizado_at: datetime = Field(default_factory=datetime.utcnow)
    actualizado_por: str = ""


class ClienteClave(SQLModel, table=True):
    """Credencial de un cliente en un portal (N por cliente). La clave se guarda
    cifrada (Fernet) y NUNCA se devuelve en las lecturas normales: solo se revela
    bajo demanda a Administradores/Super Usuarios."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    portal_id: Optional[int] = Field(default=None, foreign_key="portal.id")
    comentario: str = ""            # nota/etiqueta libre (host, "Firma Digital", etc.)
    url: str = ""                   # URL de acceso al portal/login
    odbc_nombre: str = ""           # (solo ODBC) nombre del DSN/ODBC
    odbc_dbf: str = ""              # (solo ODBC) ruta/archivo DBF
    odbc_ip: str = ""               # (solo ODBC) dirección IP del servidor
    usuario: str = ""               # usuario/login del portal
    clave_enc: str = ""             # clave cifrada (Fernet, reversible)
    actualizado_at: datetime = Field(default_factory=datetime.utcnow)
    creado_at: datetime = Field(default_factory=datetime.utcnow)


# ============================================================ Calendario de obligaciones
class PlazoVencimiento(SQLModel, table=True):
    """Calendario MAESTRO virgen: una fecha límite para un subconjunto, sin terceros.

    El subconjunto se define por el *criterio* de la obligación (ObligacionTipo.criterio):
      · nit1/nit2 → rango numérico en ``criterio_desde..criterio_hasta`` (dígitos del NIT).
      · grupo     → ``criterio_desde..criterio_hasta`` (nº de grupo) o ``criterio_valor`` (nombre).
      · municipio → ``criterio_valor`` (código DANE del municipio).
      · fijo      → aplica a todos (``criterio_desde = criterio_hasta = -1``).
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    anio: int = Field(index=True)
    obligacion_tipo_id: int = Field(foreign_key="obligaciontipo.id", index=True)
    periodo: int = 1               # 1..12 mensual · 1..6 bimestral · 1..3 cuatrimestral · 1 anual
    criterio_desde: int = -1       # -1 = aplica a todos (fecha fija)
    criterio_hasta: int = -1
    criterio_valor: str = ""       # municipio (DANE) o nombre de grupo, si aplica
    fecha: Optional[date] = None
    nota: str = ""


class AnclaPeriodo(SQLModel, table=True):
    """Ancla de 'Generar año' del Calendario (tabla compartida, dueña = Calendario).
    Maestros la lee solo para saber si una obligación tiene entradas en el Calendario."""

    id: Optional[int] = Field(default=None, primary_key=True)
    obligacion_tipo_id: int = Field(foreign_key="obligaciontipo.id", index=True)
    anio: int = Field(index=True)
    periodo: int = 1
    criterio_valor: str = ""
    fecha_ancla: Optional[date] = None
    nota: str = ""


class ObligacionCumplimiento(SQLModel, table=True):
    """Estado de UNA instancia (cliente × obligación × año × período). Fila rala:
    solo existe cuando se marca algo; si no hay fila, la instancia está 'pendiente'."""

    id: Optional[int] = Field(default=None, primary_key=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    obligacion_tipo_id: int = Field(foreign_key="obligaciontipo.id", index=True)
    anio: int
    periodo: int = 1
    estado: str = "presentado"     # "presentado" | "na" (no aplica) | "en_revision" (eje unificado del Calendario, F5) ; "pendiente" = sin fila. Maestros NO ramifica por este valor. La columna legada `revision` ya no es fuente de verdad (el ORM no la mapea).
    presentado_at: Optional[datetime] = None
    presentado_por: str = ""
    nota: str = ""


# ============================================================ Facturación mensual
class Facturacion(SQLModel, table=True):
    """Encabezado de una facturación de un mes (histórico). Solo superusuarios."""

    id: Optional[int] = Field(default=None, primary_key=True)
    anio: int
    mes: int                       # 1-12
    etiqueta: str = ""             # "Agosto 2026"
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    creado_por: str = ""
    aprobada_at: Optional[datetime] = None   # fecha de aprobación (None = sin aprobar)
    aprobada_por: str = ""                    # usuario que aprobó (solo superusuario)


class FacturacionItem(SQLModel, table=True):
    """Fila de una facturación. Guarda una FOTO de los datos (no referencias
    vivas) para que el histórico no cambie si luego se edita el cliente."""

    id: Optional[int] = Field(default=None, primary_key=True)
    facturacion_id: int = Field(foreign_key="facturacion.id", index=True)
    cliente_id: Optional[int] = Field(default=None, foreign_key="cliente.id")
    num_id: str = ""               # NIT/documento (foto)
    nombre: str = ""               # nombre/razón social (foto)
    rol_servicio: str = ""         # concepto base (rol del servicio)
    concepto: str = ""             # "Servicios Contables — Agosto 2026"
    valor: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(14, 2)))
    forma: str = "Fa"             # "Fa" | "CC"
    iva: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(14, 2)))
    reteiva: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(14, 2)))
    periodicidad: str = "Mes"
    observaciones: str = ""
    orden: int = 0


class CuentaCobro(SQLModel, table=True):
    """Cuenta de cobro generada EN FIRME (consume el consecutivo del emisor).

    Guarda una FOTO de todos los datos del documento al momento de generarlo
    (deudor, emisor, concepto, valor, datos de pago, nota 383) para que el PDF
    y el número sean inmutables aunque luego se edite el cliente, el emisor o la
    configuración de pago.

    Identidad de negocio ESTABLE = (anio, mes, cliente_id, concepto). Se usa así
    porque al re-guardar una facturación se borran y recrean sus ítems y su
    encabezado con ids nuevos; la cuenta de cobro emitida (y su número quemado)
    debe sobrevivir a eso. Por lo mismo los enlaces a ítem/encabezado son
    informativos y NO llevan FK (un borrado del ítem no debe bloquear ni borrar
    el documento emitido)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    # --- Identidad de negocio (estable) ---
    anio: int = Field(index=True)
    mes: int = Field(index=True)
    cliente_id: Optional[int] = Field(default=None, foreign_key="cliente.id", index=True)
    concepto: str = ""
    # --- Enlaces informativos (ids volátiles; sin FK a propósito) ---
    facturacion_id: Optional[int] = None
    facturacion_item_id: Optional[int] = Field(default=None, index=True)
    emisor_id: Optional[int] = Field(default=None, foreign_key="emisor.id", index=True)

    numero: str = Field(index=True)        # "MB-421" (prefijo + consecutivo)
    prefijo: str = ""
    consecutivo: int = 0                   # número quemado del emisor
    fecha: date                            # fecha del documento

    # --- Foto del deudor (cliente) ---
    deudor: str = ""                       # nombre/razón social
    deudor_doc: str = ""                   # "NIT. 73.083.927 - 3"
    email_destino: str = ""                # correo del cliente al momento de generar

    # --- Foto del emisor ---
    emisor_nombre: str = ""
    emisor_cedula: str = ""
    emisor_direccion: str = ""
    emisor_celular: str = ""
    nota_383: bool = False
    nota_383_texto: str = ""               # foto del texto del 383 al generar (editable en Datos de cobro)
    emisor_firma: str = ""                 # foto de la firma del emisor (data URI) al generar, para el PDF

    # --- Contenido ---
    # Una CC agrupa TODOS los conceptos CC del cliente en el mes (como la factura).
    # `conceptos` = foto JSON de los renglones [{"concepto": str, "valor": float}];
    # `concepto` = etiqueta combinada (para listado/búsqueda/nombre de archivo);
    # `valor` = TOTAL (suma de los renglones). CC viejas (pre-agrupación) traen
    # `conceptos` vacío y un solo `concepto`/`valor` (se leen como un renglón).
    conceptos: str = ""                    # JSON [{"concepto","valor"}]
    valor: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(14, 2)))

    # --- Foto de los datos de pago (config al momento de generar) ---
    pago_banco: str = ""
    pago_tipo: str = ""
    pago_numero: str = ""
    pago_titular: str = ""

    ruta_pdf: str = ""                     # ruta donde se guardó el PDF al generar (si hay carpeta configurada)

    # --- Envío ---
    estado: str = "generada"               # "generada" | "enviada" | "error"
    enviado_at: Optional[datetime] = None
    enviado_por: str = ""
    error_envio: str = ""

    creado_at: datetime = Field(default_factory=datetime.utcnow)
    creado_por: str = ""


class ConsultaGuardada(SQLModel, table=True):
    """Consulta del constructor guardada con nombre (definición estructurada en JSON).
    El Super la crea en "Generar Consultas" y la comparte a roles para que la corran
    desde el menú "Consultas". ``alcance`` = qué filas ve el consumidor:
    ``asignados`` (solo sus clientes) | ``firma`` (todas)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nombre: str = Field(index=True)
    descripcion: str = ""
    alcance: str = "asignados"      # "asignados" | "firma"
    definicion: dict = Field(default_factory=dict, sa_column=Column(JSON))  # el cuerpo de ConsultaIn
    creado_por: str = ""
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    actualizado_at: datetime = Field(default_factory=datetime.utcnow)


class ConsultaRol(SQLModel, table=True):
    """Roles que pueden ver/ejecutar una consulta guardada (N:N). El Super siempre
    puede, sin necesidad de fila aquí."""

    consulta_id: int = Field(primary_key=True)
    rol_id: int = Field(primary_key=True)


# ============================================================ Cartera / CxC (GLERP)
# La cartera por cobrar de la firma vive en GLERP (SQL Server del proveedor). El
# módulo la lee en SOLO LECTURA y guarda una FOTO (snapshot) en estas tablas:
# así la pantalla vuela, queda histórico de edades y el seguimiento de cobro —que
# es dato NUESTRO— no se huérfana cuando GLERP cierra un documento. El enlace al
# maestro de Clientes es por NIT (respeta confidencialidad y RBAC). Nunca se
# escribe en GLERP.
class CxcSync(SQLModel, table=True):
    """Resumen de UNA sincronización de cartera desde GLERP (para el histórico de
    edades / tendencia). El detalle vivo está en ``CxcItem`` (se reemplaza en cada
    sync); aquí queda la foto agregada de cada corrida, que no se borra."""

    id: Optional[int] = Field(default=None, primary_key=True)
    fecha: datetime = Field(default_factory=datetime.utcnow, index=True)
    docs: int = 0
    clientes: int = 0
    total: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    corriente: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    d1_30: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    d31_60: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    d61_90: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    d90mas: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    por: str = ""                 # usuario que sincronizó


class CxcItem(SQLModel, table=True):
    """Documento de cartera abierto (saldo<>0) traído de GLERP (``acccccxc``). Es
    la FOTO vigente: se borra y reinserta completa en cada sincronización. La edad
    (``dias_venc``/``bucket``) se calcula al sincronizar, contra la fecha de la foto."""

    id: Optional[int] = Field(default=None, primary_key=True)
    documento: str = ""           # nrofac
    tipodoc: str = ""             # tipo de documento (TD)
    nit: str = Field(default="", index=True)   # clientes.clinit (enlace por NIT)
    nombre: str = ""              # clientes.clinom (nombre en GLERP, foto)
    codcli: str = ""              # clientes.clicod (código GLERP)
    fecfac: Optional[date] = None
    venfac: int = 0               # plazo en días (vencimiento = fecfac + venfac)
    vencimiento: Optional[date] = None
    vlrfac: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    saldo: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    dias_venc: int = 0            # días vencido (negativo = aún no vence)
    bucket: str = ""              # corriente | 1-30 | 31-60 | 61-90 | 90+
    fetched_at: datetime = Field(default_factory=datetime.utcnow)


class CxcGestion(SQLModel, table=True):
    """Seguimiento de cobro por cliente (dato NUESTRO, enlazado por NIT). Una fila
    por NIT con el estado actual y el compromiso vigente; el detalle/historial va
    en ``CxcNota``."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nit: str = Field(default="", index=True, unique=True)
    # sin_gestion | en_gestion | promesa | disputa | juridico | al_dia
    estado: str = "sin_gestion"
    compromiso_fecha: Optional[date] = None
    compromiso_valor: Optional[Decimal] = Field(default=None, sa_column=Column(Numeric(16, 2)))
    proximo_contacto: Optional[date] = None
    actualizado_at: datetime = Field(default_factory=datetime.utcnow)
    actualizado_por: str = ""


class CxcNota(SQLModel, table=True):
    """Anotación del historial de gestión de cobro de un cliente (por NIT)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    nit: str = Field(default="", index=True)
    fecha: datetime = Field(default_factory=datetime.utcnow)
    usuario: str = ""
    texto: str = ""
    estado: str = ""              # foto del estado al momento de anotar
    tipo: str = "nota"            # interacción: llamada·correo·whatsapp·visita·acuerdo·nota


class CxcAccion(SQLModel, table=True):
    """Acción de cobro PROGRAMADA (agenda tipo CRM): un supervisor la crea y la
    asigna a un gestor, que la ejecuta y deja la traza en el historial (``CxcNota``).
    Puntual (una fecha); al cerrarla se puede programar la siguiente a mano."""

    id: Optional[int] = Field(default=None, primary_key=True)
    alcance: str = "cliente"           # "cliente" | "grupo"
    nit: str = Field(default="", index=True)    # objetivo si alcance=cliente
    grupo: str = Field(default="", index=True)  # objetivo si alcance=grupo
    tipo: str = "llamada"              # llamada·correo·whatsapp·visita·otro
    fecha_programada: date = Field(index=True)
    asignado_a: str = Field(default="", index=True)   # usuario.usuario (login) del gestor
    prioridad: str = "media"           # alta·media·baja
    instruccion: str = ""              # qué hacer / contexto del supervisor
    estado: str = Field(default="pendiente", index=True)  # pendiente·hecha·cancelada
    creado_por: str = ""               # usuario.usuario del supervisor
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    resuelto_por: str = ""
    resuelto_at: Optional[datetime] = None
    resultado: str = ""                # resultado al cerrar (va también al historial)


class ReasignacionLote(SQLModel, table=True):
    """Un lote de reasignación de clientes de un responsable que sale (vacaciones o
    traspaso definitivo). Guarda el estado para poder REVERTIR exacto (ver
    ``ReasignacionItem``). Cambia los FK del cliente directo (así las demás apps ven
    al reemplazo al instante); el lote es la memoria para deshacer y auditar."""

    id: Optional[int] = Field(default=None, primary_key=True)
    saliente_id: int = Field(foreign_key="usuario.id", index=True)   # quien sale
    tipo: str = "vacaciones"           # "vacaciones" (revertible) | "definitiva"
    fecha_retorno: Optional[date] = None               # solo vacaciones
    estado: str = Field(default="activa", index=True)  # activa | revertida | revertida_parcial
    nota: str = ""
    creado_por: str = ""
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    revertida_por: str = ""
    revertida_at: Optional[datetime] = None


class ReasignacionItem(SQLModel, table=True):
    """Detalle de un lote: un cliente+rol que cambió, con su valor anterior (de_id)
    para restaurarlo. La reversa solo restaura si el cliente sigue en ``a_id`` (no se
    pisa un cambio manual posterior)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    lote_id: int = Field(foreign_key="reasignacionlote.id", index=True)
    cliente_id: int = Field(foreign_key="cliente.id", index=True)
    rol: str = ""                      # nombre del campo FK en Cliente (p.ej. responsable_impuestos_id)
    de_id: Optional[int] = None        # responsable anterior (para revertir)
    a_id: Optional[int] = None         # responsable nuevo
    revertido: bool = False


class ReasignacionCorreo(SQLModel, table=True):
    """Bitácora de los correos de notificación de un lote (uno por destinatario =
    Responsable de Impuestos avisado). Permite mostrar "Enviado ✓ fecha" y pedir
    confirmación antes de reenviar."""

    id: Optional[int] = Field(default=None, primary_key=True)
    lote_id: int = Field(foreign_key="reasignacionlote.id", index=True)
    destinatario_id: int = Field(foreign_key="usuario.id", index=True)
    para: str = ""
    enviado_at: datetime = Field(default_factory=datetime.utcnow)
    enviado_por: str = ""


class Sesion(SQLModel, table=True):
    """Sesión activa de un usuario para coordinar 'una sola sesión por equipo':
    el JWT lleva el `jti` y se valida contra esta tabla en cada petición. Solo se
    permite una sesión activa y fresca por usuario a la vez (bloquea el ingreso en
    un 2º equipo mientras la 1ª siga viva). Propia de Maestros (esquema maestros)."""

    id: Optional[int] = Field(default=None, primary_key=True)
    usuario_id: int = Field(index=True)
    jti: str = Field(index=True, unique=True)   # id del token (para revocar/validar)
    equipo: str = ""                            # hostname del equipo donde se inició
    activa: bool = True
    creado_at: datetime = Field(default_factory=datetime.utcnow)
    ultima_actividad: datetime = Field(default_factory=datetime.utcnow)
