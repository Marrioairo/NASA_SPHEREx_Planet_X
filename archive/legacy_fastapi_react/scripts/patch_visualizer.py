"""Patch quirúrgico del Blink Comparator y gráfica espectral en SpherexVisualizer.tsx"""
import re

filepath = 'src/components/SpherexVisualizer.tsx'
content = open(filepath, 'r', encoding='utf-8').read()

# ============================================================
# PATCH 1: Badge de desplazamiento y borde reactivo al blink
# Insertamos el badge justo ANTES del div contenedor del tile
# ============================================================
OLD_BLINK_DIV = """      {/* Blink comparator & Optical Viewer with WCS Reticle */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '0.85rem',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            backgroundColor: '#020617',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            border: '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: 'inset 0 0 30px rgba(0,0,0,0.8)'
          }}
        >"""

NEW_BLINK_DIV = """      {/* Blink comparator & Optical Viewer with WCS Reticle */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '0.85rem',
        }}
      >
        {/* Badge Shift + Vector de desplazamiento proporcional */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div
            data-testid="shift-detected-badge"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.3rem 0.75rem',
              borderRadius: '0.375rem',
              backgroundColor: autoBlink
                ? (isPlanetX ? 'rgba(244,63,94,0.3)' : 'rgba(245,158,11,0.25)')
                : 'rgba(30,41,59,0.8)',
              border: autoBlink
                ? (isPlanetX ? '1px solid #f43f5e' : '1px solid #f59e0b')
                : '1px solid #334155',
              color: autoBlink ? (isPlanetX ? '#fca5a5' : '#fde68a') : '#94a3b8',
              fontSize: '0.75rem',
              fontWeight: 700,
              fontFamily: 'ui-monospace, monospace',
              transition: 'all 0.3s ease',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>{autoBlink ? '◉' : '○'}</span>
            <span>
              BLINK {autoBlink ? 'ACTIVO' : 'PAUSADO'} &nbsp;|&nbsp;
              {'\u0394\u03b8'} = <strong>{formatNumber(candidate.shift_arcsec, 2)}&quot;</strong>
              {isPlanetX && autoBlink && (
                <span style={{ marginLeft: '0.4rem', color: '#f87171' }}>&larr; PARALAJE PLANETA X</span>
              )}
            </span>
          </div>
          {/* Barra de vector proporcional al shift */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontFamily: 'monospace', color: '#64748b' }}>
            <span style={{ color: '#38bdf8' }}>E1</span>
            <div style={{
              display: 'inline-block',
              width: `${Math.min(80, Math.max(12, candidate.shift_arcsec * 3))}px`,
              height: '2px',
              background: `linear-gradient(to right, #38bdf8, ${isPlanetX ? '#f43f5e' : '#f59e0b'})`,
              borderRadius: '2px',
            }} />
            <span style={{ color: isPlanetX ? '#f43f5e' : '#f59e0b' }}>&#9654; E2</span>
            <span style={{ color: '#475569', marginLeft: '0.2rem' }}>
              {candidate.shift_arcsec >= 10 ? '(PARALAJE ORBITAL)' : candidate.shift_arcsec >= 1 ? '(MOVIMIENTO PROPIO)' : '(\u0394 m\u00ednimo)'}
            </span>
          </div>
        </div>

        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            backgroundColor: '#020617',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            border: autoBlink
              ? `1px solid ${isPlanetX ? '#f43f5e' : '#38bdf8'}`
              : '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: autoBlink
              ? `inset 0 0 30px rgba(0,0,0,0.8), 0 0 8px ${isPlanetX ? 'rgba(244,63,94,0.3)' : 'rgba(56,189,248,0.2)'}`
              : 'inset 0 0 30px rgba(0,0,0,0.8)',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
          }}
        >"""

if OLD_BLINK_DIV in content:
    content = content.replace(OLD_BLINK_DIV, NEW_BLINK_DIV, 1)
    print("[OK] PATCH 1 aplicado: Badge de shift + borde reactivo")
else:
    print("[ERROR] PATCH 1: Bloque original no encontrado. Revisando...")
    # Debug: buscar secuencia parcial
    idx = content.find("Blink comparator")
    print(f"  Posicion 'Blink comparator': {idx}")
    if idx > 0:
        print(repr(content[idx-10:idx+200]))

# ============================================================
# PATCH 2: Líneas verticales de absorción físicas en la gráfica
# Añadimos marcadores exactos en CH4 (1.6, 3.3 µm) y Thermal Peak (4.5 µm)
# Se insertan como overlays SVG DENTRO del contenedor de barras
# ============================================================

OLD_SPECTRAL_FOOTER = """            {/* Marcadores físicos de absorción */}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: '#64748b', marginTop: '0.35rem', fontFamily: 'monospace' }}>
              <span>0.75 µm</span>
              <span style={{ color: '#f59e0b' }}>CH₄ (1.6 µm)</span>
              <span style={{ color: '#f59e0b' }}>CH₄ (3.3 µm)</span>
              <span style={{ color: '#f43f5e' }}>Thermal Peak (4–5 µm)</span>
              <span>5.0 µm</span>
            </div>"""

NEW_SPECTRAL_FOOTER = """            {/* Marcadores físicos de absorción con líneas verticales exactas */}
            <div style={{ position: 'relative', marginTop: '0.35rem', height: '28px' }}>
              {/* Escala: 102 bandas = 0.75 a 5.0 µm = rango 4.25 µm */}
              {/* CH4 1.6 µm -> posición % = (1.6 - 0.75) / 4.25 = ~20% */}
              {/* CH4 3.3 µm -> posición % = (3.3 - 0.75) / 4.25 = ~60% */}
              {/* Thermal 4.5 µm -> posición % = (4.5 - 0.75) / 4.25 = ~88.2% */}
              <div style={{ position: 'absolute', left: '0%', fontSize: '0.6rem', color: '#475569', fontFamily: 'monospace' }}>0.75µm</div>
              <div style={{ position: 'absolute', left: 'calc(20% - 20px)', fontSize: '0.65rem', color: '#f59e0b', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>CH₄<br/>1.6µm
              </div>
              <div style={{ position: 'absolute', left: 'calc(60% - 20px)', fontSize: '0.65rem', color: '#f59e0b', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>CH₄<br/>3.3µm
              </div>
              <div style={{ position: 'absolute', left: 'calc(88% - 30px)', fontSize: '0.65rem', color: '#f43f5e', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>Thermal<br/>4.5µm
              </div>
              <div style={{ position: 'absolute', right: '0%', fontSize: '0.6rem', color: '#475569', fontFamily: 'monospace' }}>5.0µm</div>
            </div>
            {/* Leyenda científica */}
            {(candidate.target_type === 'brown_dwarfs' || candidate.target_type === 'planet_x') && (
              <div style={{
                marginTop: '0.5rem',
                padding: '0.3rem 0.6rem',
                borderRadius: '0.25rem',
                backgroundColor: 'rgba(15,23,42,0.8)',
                border: `1px solid ${candidate.target_type === 'planet_x' ? '#f43f5e' : '#f59e0b'}`,
                fontSize: '0.68rem',
                fontFamily: 'monospace',
                color: '#94a3b8',
                lineHeight: 1.4,
              }}>
                {candidate.target_type === 'planet_x'
                  ? '⚡ Firma IR: Nulo óptico (<0.9µm) + emisión térmica en 4–5µm → Cuerpo masivo frío transneptuniano (300–800 AU)'
                  : '⚡ Firma IR: Absorción CH₄ en 1.6 y 3.3µm → Enana Marrón tipo T/Y (Teff < 500K)'}
              </div>
            )}"""

if OLD_SPECTRAL_FOOTER in content:
    content = content.replace(OLD_SPECTRAL_FOOTER, NEW_SPECTRAL_FOOTER, 1)
    print("[OK] PATCH 2 aplicado: Líneas verticales de absorción físicas")
else:
    print("[ERROR] PATCH 2: Bloque espectral original no encontrado")
    idx = content.find("Marcadores físicos")
    if idx > 0:
        print(repr(content[idx:idx+300]))

open(filepath, 'w', encoding='utf-8').write(content)
print("[DONE] Archivo guardado.")

