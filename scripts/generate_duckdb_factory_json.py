import json
import os
import shutil

data = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "meta": {
    "proyecto": "KrishnaX Space — SPHEREx Time-Domain Explorer",
    "documento": "Especificación Técnica: Integración del Motor DuckDB y Protocolo de Factoría Agéntica",
    "version": "1.0.0",
    "fecha_creacion": "2026-11-16",
    "repositorio": "https://github.com/Marrioairo/NASA_SPHEREx_Planet_X",
    "produccion_url": "https://krishnaxspace.westus2.cloudapp.azure.com"
  },
  "motor_duckdb": {
    "resumen_ejecutivo": "Motor analítico OLAP embebido (in-process) para consulta espacial y fotométrica ultrarrápida sobre millones de registros de catálogos astronómicos (Gaia DR3 y CatWISE2020) en formato Apache Parquet, eliminando el consumo de memoria de bases de datos tradicionales y saturaciones de red.",
    "justificacion_arquitectonica": {
      "problema_resuelto": "Cruzar detecciones transitorias de SPHEREx contra 1,800M de fuentes estelares de Gaia DR3 y 1,890M de fuentes infrarrojas de CatWISE para descartar estrellas conocidas y calcular movimientos propios en tiempo real (latencia inferior a 50 ms).",
      "comparativa_tecnologica": {
        "postgresql_mysql": "Descartados: Requerían un servidor demonio activo consumiendo 2 a 4 GB de RAM en la máquina virtual Azure, con tiempos de ingestión lentos e indexación B-Tree rígida.",
        "sqlite": "Descartado: Motor OLTP basado en filas; colapsaba y bloqueaba el proceso de Python al ejecutar escaneos de cono astronómico y agregaciones sobre millones de filas.",
        "duckdb_in_process": "Seleccionado: Motor OLAP columnar embebido, cero demonios externos, ejecución vectorizada SIMD, soporte nativo directo para archivos Parquet comprimidos con Snappy/Zstd y consultas espaciales en memoria compartida sin serialización."
      }
    },
    "especificaciones_tecnicas": {
      "modo_ejecucion": "In-Process (dentro del intérprete de Python, sin sockets externos ni sobrecarga de red)",
      "almacenamiento_origen": "Archivos Apache Parquet particionados por teselas espaciales (data/catalogs/gaia_dr3/*.parquet y data/catalogs/catwise/*.parquet)",
      "estrategia_concurrencia": "Conexiones de sólo lectura creadas por hilo de Gunicorn (duckdb.connect(read_only=True)) evitando contención de bloqueos entre peticiones concurrentes.",
      "vectorizacion": "Ejecución SIMD con soporte nativo de expresiones matemáticas trigonométricas (radians, sin, cos, acos) para distancias angulares en esfera celeste."
    },
    "pipeline_de_integracion_paso_a_paso": [
      {
        "paso": 1,
        "nombre": "Acondicionamiento y Particionado de Catálogos a Parquet",
        "descripcion": "Conversión de volcados masivos CSV/FITS a formato columnar Parquet, particionados por rango de Declinación o índice HEALPix orden 5, aplicando compresión Snappy y metadatos de esquema estricto.",
        "script_referencia": "tools/prepare_parquet_catalogs.py",
        "columnas_clave": ["source_id", "ra", "dec", "pmra", "pmdec", "phot_g_mean_mag", "w1mpro", "w2mpro"]
      },
      {
        "paso": 2,
        "nombre": "Módulo de Enlace Backend Python-DuckDB",
        "descripcion": "Implementación de la clase CatalogEngine en el backend que inicializa la sesión DuckDB, registra las rutas glob de Parquet y ejecuta búsquedas en cono espacial (cone search).",
        "archivo_destino": "engine_duckdb.py"
      },
      {
        "paso": 3,
        "nombre": "Ecuación Astrométrica de Filtrado Espacial en SQL",
        "descripcion": "Cálculo de la fórmula de Gran Círculo en SQL nativo para determinar separación angular y filtrar estrellas dentro del radio de búsqueda r_arcsec.",
        "sql_template": "SELECT source_id, ra, dec, pmra, pmdec, phot_g_mean_mag, degrees(acos(least(1.0, greatest(-1.0, sin(radians($dec_target)) * sin(radians(dec)) + cos(radians($dec_target)) * cos(radians(dec)) * cos(radians(ra - $ra_target)))))) * 3600.0 AS sep_arcsec FROM read_parquet('data/catalogs/gaia_dr3/*.parquet') WHERE ra BETWEEN ($ra_target - $rad_deg) AND ($ra_target + $rad_deg) AND dec BETWEEN ($dec_target - $rad_deg) AND ($dec_target + $rad_deg) HAVING sep_arcsec <= $radius_arcsec ORDER BY sep_arcsec ASC LIMIT $limit"
      },
      {
        "paso": 4,
        "nombre": "Propagación Temporal de Movimiento Propio",
        "descripcion": "Corrección de coordenadas de estrellas de catálogo a la época de observación de la placa SPHEREx: ra_epoch = ra + (pmra / cos(dec)) * delta_t_anios; dec_epoch = dec + pmdec * delta_t_anios.",
        "ejecucion": "Vectorizada en DuckDB SQL en la misma consulta."
      },
      {
        "paso": 5,
        "nombre": "Exposición de Rutas API Flask y Fallback",
        "descripcion": "Integración en app.py (/api/catalog/gaia, /api/catalog/catwise). Si los archivos Parquet locales no cubren la tesela, el backend conmuta transparentemente a los servidores TAP de ESA/VizieR sin interrumpir la interfaz del usuario.",
        "tolerancia_fallos": "Manejado por el Circuit Breaker de KrishnaX Space."
      }
    ],
    "codigo_ejemplo_implementacion": "import duckdb\n\nclass DuckDBCatalogEngine:\n    def __init__(self, data_dir='data/catalogs'):\n        self.con = duckdb.connect(database=':memory:', read_only=False)\n        self.data_dir = data_dir\n\n    def cone_search_gaia(self, ra, dec, radius_arcsec, epoch=2026.0, limit=100):\n        rad_deg = radius_arcsec / 3600.0\n        query = '''\n            SELECT source_id, ra, dec, pmra, pmdec, phot_g_mean_mag,\n                   degrees(acos(least(1.0, greatest(-1.0,\n                       sin(radians($dec_target)) * sin(radians(dec)) +\n                       cos(radians($dec_target)) * cos(radians(dec)) * cos(radians(ra - $ra_target))\n                   )))) * 3600.0 AS sep_arcsec\n            FROM read_parquet('data/catalogs/gaia_dr3/*.parquet')\n            WHERE ra BETWEEN ($ra_target - $rad_deg) AND ($ra_target + $rad_deg)\n              AND dec BETWEEN ($dec_target - $rad_deg) AND ($dec_target + $rad_deg)\n            HAVING sep_arcsec <= $radius_arcsec\n            ORDER BY sep_arcsec ASC\n            LIMIT $limit\n        '''\n        return self.con.execute(query, {\n            'ra_target': ra, 'dec_target': dec, 'rad_deg': rad_deg,\n            'radius_arcsec': radius_arcsec, 'limit': limit\n        }).fetchall()"
  },
  "protocolo_factoria_agentes": {
    "mision": "Marco de gobernanza, orquestación y control de calidad para el enjambre de agentes de IA en el proyecto KrishnaX Space.",
    "principios_inmutables": [
      "REGLA 1 (Integridad Científica Zero-Trust): Queda estrictamente prohibido simular o inventar candidatos de 'Planeta X'. Todo candidato registrado (PX-###) debe derivarse de mediciones astrométricas de centroide en múltiples épocas.",
      "REGLA 2 (Diseño Aeroespacial): Cero emojis banales en la interfaz de usuario. Todo elemento de control se renderiza mediante SVG vectorial estilizado.",
      "REGLA 3 (Aislamiento de Seguridad): El proceso de aplicación Python/Gunicorn corre enlazado únicamente a 127.0.0.1:8001. Todo tráfico público ingresa cifrado por Nginx en puertos 80/443.",
      "REGLA 4 (Zero-Build Frontend): La interfaz estática (HTML/CSS/JS) no debe requerir empaquetadores complejos (Webpack/Vite) en producción; las librerías científicas (Aladin Lite, Plotly.js) deben residir embebidas localmente en static/vendor/.",
      "REGLA 5 (Validación Continua): Ningún cambio de código se fusiona a 'master' ni se despliega en producción sin pasar la suite de pruebas sintéticas ('python -m tests.test_synthetic') con código de salida 0."
    ],
    "roles_y_orquestacion": {
      "claude_code_anthropic": {
        "rol": "Ingeniero Astrofísico y Desarrollador Frontend",
        "responsabilidades": [
          "Modelado matemático de WCS y reproyección astronómica.",
          "Desarrollo del comparador de parpadeo a 60 FPS y visualizador térmico falso color.",
          "Generación de la suite de pruebas sintéticas y bancos de prueba de calibración."
        ]
      },
      "antigravity_google_deepmind": {
        "rol": "Arquitecto de Infraestructura, Ciberseguridad y Despliegue",
        "responsabilidades": [
          "Aprovisionamiento y endurecimiento de la máquina virtual Azure.",
          "Configuración de políticas de red NSG, proxy inverso Nginx y certificados SSL Let's Encrypt.",
          "Implementación del Circuit Breaker inteligente y lectura de cubos AWS S3 por rangos HTTP.",
          "Auditoría de consistencia entre repositorios y ramas git."
        ]
      },
      "protocolo_memoria_goldfish": {
        "concepto": "Gestor de Memoria Dinámica de Corto Plazo",
        "funcion": "Aísla la ventana de contexto operativo inmediato; absorbe logs de terminal, trazas de depuración y salidas de prueba volátiles sin degradar las directivas permanentes del proyecto."
      },
      "protocolo_memoria_elephant": {
        "concepto": "Guardián de Persistencia y Grafo de Estado de Largo Plazo",
        "funcion": "Mantiene el archivo maestro de estado del proyecto (docs/krishna_x_space_project_handoff.json), las reglas inmutables de la misión y la trazabilidad de decisiones para sincronizar sesiones y transferir conocimiento entre modelos."
      },
      "cluster_colab_gpu_testbed": {
        "concepto": "Clúster de Aceleración y Auditoría en la Nube",
        "funcion": "Entorno GPU (NVIDIA T4) conectado vía túnel seguro para ejecutar pruebas sintéticas masivas y auditorías de código estático sin impactar la CPU del servidor de producción."
      }
    },
    "flujo_del_ciclo_de_vida_de_tareas": [
      "Fase 1 (Incepción): Recepción de directiva y revisión de reglas inmutables.",
      "Fase 2 (Delegación): Asignación de tareas entre Claude Code (código astrofísico) y Antigravity (infraestructura/red).",
      "Fase 3 (Auditoría en Colab): Validación de sintaxis, dependencias y seguridad en clúster acelerado.",
      "Fase 4 (Comprobación Sintética Local): Ejecución de 'python -m tests.test_synthetic' y verificación de centroides astrométricos.",
      "Fase 5 (Despliegue y Pruebas Externas): Carga vía SCP a la VM Azure, reinicio de servicio systemd y verificación externa con curl a endpoints HTTPS.",
      "Fase 6 (Sincronización Git): Commit descriptivo y push sincronizado a 'master' y 'develop'."
    ],
    "prompts_oficiales_de_la_factoria": {
      "system_prompt_factoria": "Eres un agente de la factoría de ingeniería de KrishnaX Space para el reto NASA Space Apps 2026. Tu objetivo es mantener una plataforma web astronómica de alta precisión, resiliente y de grado aeroespacial. Antes de modificar archivos, consulta README.md, config.json y docs/krishna_x_space_project_handoff.json. Respeta la arquitectura: Python Flask en loopback 127.0.0.1:8001, Nginx en 80/443, consultas Parquet vectorizadas en DuckDB, interfaz sin compilación con Plotly y Aladin embebidos, y conmutación automática a AWS S3 si IPAC responde 502. Cumple las reglas inmutables: cero emojis en UI, nunca inventes objetos 'Planet X', y valida cada cambio con 'python -m tests.test_synthetic' antes de autorizar el despliegue.",
      "cadena_de_prompts_secuenciales": [
        {
          "id": "PROMPT-01",
          "nombre": "Despliegue Base y Verificación Local",
          "prompt": "Instala dependencias desde requirements.txt, ejecuta app.py y valida http://localhost:8001 cargando la Estrella de Barnard en detalle estándar. Confirma en la pestaña Log que no existan excepciones no capturadas. Si IRSA responde 502, documenta el estado y valida el respaldo precalculado."
        },
        {
          "id": "PROMPT-02",
          "nombre": "Ingesta Automatizada de SPHEREx DR1",
          "prompt": "NASA e IRSA publicaron la entrega DR1. Agrégala a config.json en 'collections' con la prioridad más alta. Verifica mediante /api/debug/sia que se mapeen access_url, t_min y energy_bandpassname. Reconstruye los benchmarks precalculados con tools/build_benchmarks.py."
        },
        {
          "id": "PROMPT-03",
          "nombre": "Circuit Breaker para Fallas 502/504 de Archivo",
          "prompt": "Analiza los errores de proxy 502 y tiempos de espera en los servicios SIA de Caltech. Implementa un Circuit Breaker defensivo en spherex.py que intercepte fallas repetidas y conmute automáticamente a la lectura del cubo DR1 en AWS S3 sin interrumpir la interfaz del usuario. Reproduce en tests.test_synthetic."
        },
        {
          "id": "PROMPT-04",
          "nombre": "Sonda de Lectura por Rangos en AWS S3",
          "prompt": "Comprueba el acceso al cubo HEALPix orden 5 de SPHEREx DR1 en AWS S3 usando peticiones HTTP Range: 'https://nasa-irsa-spherex.s3.us-east-1.amazonaws.com/dr1/hips5_cube/hips_20261026/Norder5/Dir0/Npix445_cube.fits'. Valida respuestas HTTP 200/206. Prueba GOODS-S (RA 53.16, Dec -27.78) en modo Cubo DR1."
        },
        {
          "id": "PROMPT-05",
          "nombre": "Integración del Motor DuckDB sobre Catálogos Parquet",
          "prompt": "Implementa el motor DuckDB in-process para realizar búsquedas en cono espacial sobre archivos Parquet de Gaia DR3 (1,800M filas) y CatWISE2020. Asegura que la consulta SQL calcule distancias de gran círculo mediante funciones trigonométricas vectorizadas y aplique corrección por movimiento propio en milisegundos."
        },
        {
          "id": "PROMPT-06",
          "nombre": "Validación de Movimiento Propio en Datos de Vuelo",
          "prompt": "Utilizando visitas reales de SPHEREx DR1 para la Estrella de Barnard, usa la herramienta Measure (snap activo) entre primera y última época. Calcula el movimiento propio angular (arcsec/año) y ángulo de posición. Valida contra los parámetros de referencia de Gaia DR3 (~10.4''/año, PA ~356°)."
        },
        {
          "id": "PROMPT-07",
          "nombre": "Optimización del Algoritmo Detector de Objetos",
          "prompt": "Perfecciona el algoritmo en static/movers.js sin degradar las métricas estadísticas. Ejecuta 'node tests/movers_sim.js' y confirma una tasa de recuperación superior al 90% para objetos tipo WISE 0855 con menos de 0.05 falsos positivos por campo estelar."
        },
        {
          "id": "PROMPT-08",
          "nombre": "Internacionalización Dinámica en 7 Idiomas",
          "prompt": "Desarrolla el diccionario estático y dinámico en static/i18n.js para inglés, español, portugués, francés, italiano, alemán y ruso. Comprueba que las plantillas con marcadores de posición ({placeholders}) y atributos DOM se rendericen fluidamente sin recargar la página."
        },
        {
          "id": "PROMPT-09",
          "nombre": "Contexto Espacial y Huellas del Telescopio JWST",
          "prompt": "Conecta el servicio TAP de CADC para extraer huellas poligonales de observación del James Webb (NIRCam, MIRI, NIRISS) que se solapen con el campo de SPHEREx. Vincula las huellas al visualizador Aladin Lite superponiendo capas HiPS de ESASky para el objetivo VV 114."
        },
        {
          "id": "PROMPT-10",
          "nombre": "Endurecimiento de Producción y Blindaje de Red en Azure",
          "prompt": "Configura la máquina virtual Azure (vm-NASA-web): enlaza Gunicorn exclusivamente a 127.0.0.1:8001 con 2 workers y 16 hilos. Ajusta Nginx con redirección 301 a HTTPS y certificado TLS 1.3 Let's Encrypt. Configura el NSG de Azure cerrando el puerto 8001 al exterior y permitiendo solo 80, 443 y 22."
        },
        {
          "id": "PROMPT-11",
          "nombre": "Precalculados de Alta Velocidad para Demostración",
          "prompt": "Genera copias precalculadas fuera de línea para los 5 objetivos principales del reto (Barnard, eps Indi B, WISE 0855, RW Aurigae, R Draconis) en data/benchmarks/<target>.json, permitiendo una carga instantánea (<10 ms) durante la presentación en vivo ante el jurado sin depender de la red."
        },
        {
          "id": "PROMPT-12",
          "nombre": "Auditoría de Declaración de IA y Entrega a la NASA",
          "prompt": "Redacta la documentación oficial de entrega cumpliendo la política de divulgación de IA de la NASA. Detalla la orquestación híbrida de Claude Code y Antigravity, el entorno GPU en Google Colab, la justificación del monolito modular frente a microservicios y la trazabilidad de los prompts."
        }
      ]
    }
  }
}

os.makedirs('docs', exist_ok=True)
out_path = 'docs/duckdb_and_factory_protocol.json'
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(data, f, indent=2, ensure_ascii=False)

print(f"Generated JSON at: {out_path} ({os.path.getsize(out_path)} bytes)")

user_downloads = r'C:\Users\carlo\Downloads'
if os.path.exists(user_downloads):
    target_dl = os.path.join(user_downloads, 'duckdb_and_factory_protocol.json')
    try:
        shutil.copy2(out_path, target_dl)
        print(f"Copied to user downloads: {target_dl}")
    except Exception as e:
        print(f"Could not copy to Downloads: {e}")
