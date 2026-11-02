# ===================================================
# DOCKERFILE MULTI-STAGE: NASA SPHEREx & PLANET X
# Combina Frontend (React 19) + Backend (FastAPI + DuckDB)
# ===================================================

# --- ETAPA 1: Compilar Frontend (Node.js) ---
FROM node:22-alpine AS frontend-builder
WORKDIR /build

COPY package*.json tsconfig*.json vite.config.ts ./
RUN npm ci

COPY src/ ./src
COPY index.html ./ 2>/dev/null || true
RUN npm run build || mkdir -p dist

# --- ETAPA 2: Runtime de Producción (Python + FastAPI) ---
FROM python:3.12-slim AS runner
WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PORT=8000

# Dependencias del sistema
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Instalar dependencias Python
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copiar código del backend y scripts
COPY app/ ./app
COPY scripts/ ./scripts

# Generar dataset Parquet físico en la imagen
RUN python scripts/generate_spherex_parquet.py

# Copiar el frontend compilado desde la Etapa 1
COPY --from=frontend-builder /build/dist ./dist

# Puerto expuesto para Azure Container Apps
EXPOSE 8000

# Comando de arranque del servidor Uvicorn
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

