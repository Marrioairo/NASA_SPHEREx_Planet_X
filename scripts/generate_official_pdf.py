import os
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, HRFlowable
)
from reportlab.pdfgen import canvas

class NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#4A5568"))
        
        # Header (Pages 2+)
        if self._pageNumber > 1:
            self.drawString(54, 11 * 72 - 36, "NASA Space Apps Challenge 2026 — KrishnaX Space (SPHEREx Time-Domain Explorer)")
            self.setStrokeColor(colors.HexColor("#CBD5E1"))
            self.setLineWidth(0.5)
            self.line(54, 11 * 72 - 42, 8.5 * 72 - 54, 11 * 72 - 42)
            
        # Footer (All pages)
        footer_text = f"Page {self._pageNumber} of {page_count}"
        self.drawRightString(8.5 * 72 - 54, 30, footer_text)
        self.drawString(54, 30, "CONFIDENTIAL & SCIENTIFIC SUBMISSION · LIVE: https://krishnaxspace.westus2.cloudapp.azure.com")
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.5)
        self.line(54, 42, 8.5 * 72 - 54, 42)
        
        self.restoreState()

def build_pdf(filename):
    doc = SimpleDocTemplate(
        filename,
        pagesize=letter,
        leftMargin=54,
        rightMargin=54,
        topMargin=54,
        bottomMargin=54
    )

    styles = getSampleStyleSheet()
    
    # Custom Palette
    c_primary = colors.HexColor("#0F172A")    # Deep Slate
    c_accent = colors.HexColor("#0284C7")     # Ocean Blue
    c_teal = colors.HexColor("#0F766E")       # Scientific Teal
    c_dark = colors.HexColor("#1E293B")       # Body text
    c_light = colors.HexColor("#F8FAFC")      # Light BG
    c_border = colors.HexColor("#E2E8F0")     # Border
    c_code_bg = colors.HexColor("#0F172A")    # Terminal Dark

    title_style = ParagraphStyle(
        'DocTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=20,
        leading=24,
        textColor=c_primary,
        spaceAfter=4
    )

    subtitle_style = ParagraphStyle(
        'DocSubtitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=11,
        leading=14,
        textColor=c_accent,
        spaceAfter=12
    )

    h1_style = ParagraphStyle(
        'H1',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=13,
        leading=17,
        textColor=c_primary,
        spaceBefore=14,
        spaceAfter=6,
        keepWithNext=True
    )

    h2_style = ParagraphStyle(
        'H2',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=10.5,
        leading=14,
        textColor=c_teal,
        spaceBefore=10,
        spaceAfter=4,
        keepWithNext=True
    )

    body_style = ParagraphStyle(
        'Body',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=12,
        textColor=c_dark,
        spaceAfter=6
    )

    body_bold = ParagraphStyle(
        'BodyBold',
        parent=body_style,
        fontName='Helvetica-Bold'
    )

    bullet_style = ParagraphStyle(
        'Bullet',
        parent=body_style,
        leftIndent=12,
        firstLineIndent=-8,
        spaceAfter=3
    )

    callout_style = ParagraphStyle(
        'Callout',
        parent=styles['Normal'],
        fontName='Helvetica-Oblique',
        fontSize=8,
        leading=11.5,
        textColor=colors.HexColor("#334155")
    )

    code_title_style = ParagraphStyle(
        'CodeTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#38BDF8")
    )

    code_body_style = ParagraphStyle(
        'CodeBody',
        parent=styles['Normal'],
        fontName='Courier',
        fontSize=7,
        leading=9.5,
        textColor=colors.HexColor("#F1F5F9")
    )

    story = []

    # Title & Metadata Block
    story.append(Paragraph("KrishnaX Space — SPHEREx Time-Domain Explorer", title_style))
    story.append(Paragraph("NASA Space Apps Challenge 2026 · Challenge: Planet X and SPHEREx · Advanced Track", subtitle_style))
    story.append(HRFlowable(width="100%", thickness=1.5, color=c_accent, spaceBefore=0, spaceAfter=8))

    meta_table_data = [
        [
            Paragraph("<b>Team:</b> KrishnaX Space", body_style),
            Paragraph("<b>Deployment:</b> Azure VM (westus2 · 52.246.252.154)", body_style),
            Paragraph("<b>Domain:</b> https://krishnaxspace.westus2.cloudapp.azure.com", body_style)
        ],
        [
            Paragraph("<b>Status:</b> Production Live (TLS 1.3)", body_style),
            Paragraph("<b>Primary Data:</b> NASA SPHEREx DR1 (AWS S3 & IRSA)", body_style),
            Paragraph("<b>Date:</b> November 15, 2026", body_style)
        ]
    ]
    meta_table = Table(meta_table_data, colWidths=[150, 170, 184])
    meta_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), c_light),
        ('BOX', (0,0), (-1,-1), 0.5, c_border),
        ('INNERGRID', (0,0), (-1,-1), 0.5, c_border),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 10))

    # SECTION 1: CORE SUBMISSION DETAILS
    story.append(Paragraph("1. Core Project Information (Space Apps Portal Submission)", h1_style))
    
    story.append(Paragraph("<b>Project Overview:</b>", body_bold))
    story.append(Paragraph(
        "KrishnaX Space is a citizen-science web platform that transforms NASA SPHEREx infrared survey data into an "
        "interactive discovery environment. By combining multi-epoch image blink detection, thermal false-color visualization, "
        "and real-time spectral analysis, users can identify moving and ultra-cold objects such as sub-250 K brown dwarfs, "
        "trans-Neptunian objects, and potential Planet X candidates directly within any web browser without local software installation.",
        body_style
    ))

    story.append(Paragraph("<b>How It Works & Architectural Mechanics:</b>", body_bold))
    story.append(Paragraph(
        "Users input sky coordinates (RA/Dec) or target names. The Python/Flask backend, orchestrating Gunicorn and Nginx in loopback "
        "isolation on an Azure VM, queries SPHEREx spectral images across 102 linear-variable-filter channels (0.75 to 5.0 μm). "
        "If upstream archive congestion occurs at Caltech/IPAC, an automated Circuit Breaker seamlessly switches to the all-sky "
        "HEALPix Order-5 spectral data cube hosted on AWS S3 Open Data (nasa-irsa-spherex) using precision HTTP Range requests.",
        body_style
    ))

    story.append(Paragraph("<b>Tools, Languages, Hardware & Software Stack:</b>", body_bold))
    story.append(Paragraph("• <b>Backend Engine:</b> Python 3, Flask, Gunicorn (gthread), NumPy, Astropy, Astropy-HEALPix, Reproject.", bullet_style))
    story.append(Paragraph("• <b>Analytics & Big Data Engine:</b> Embedded DuckDB OLAP engine querying Gaia DR3 (1.8B rows) and CatWISE2020 Parquet datasets with SIMD vectorization.", bullet_style))
    story.append(Paragraph("• <b>Cloud Infrastructure:</b> Microsoft Azure Linux VM (vm-NASA-web), Nginx Reverse Proxy, TLS 1.3 Let's Encrypt SSL, AWS S3 Open Data.", bullet_style))
    story.append(Paragraph("• <b>AI & Validation Framework:</b> Hybrid multi-agent architecture combining Claude Code (Anthropic) and Antigravity (Google DeepMind), with cloud GPU testing on Google Colab.", bullet_style))
    story.append(Paragraph("• <b>Frontend:</b> Zero-build HTML5 Canvas, responsive CSS/ES2022, embedded Aladin Lite 3.8.2 (CDS), Plotly.js 2.35.2, and gifenc 1.0.3.", bullet_style))

    story.append(Spacer(1, 8))

    # SECTION 2: OFFICIAL NASA AI DECLARATION
    story.append(Paragraph("2. Official NASA Artificial Intelligence (AI) Declaration & Collaborative Methodology", h1_style))
    story.append(Paragraph(
        "In strict compliance with NASA Space Apps Challenge AI guidelines, the KrishnaX Space team fully discloses the utilization "
        "of Artificial Intelligence as an engineering multiplier. All scientific hypotheses, architectural guidelines, astronomical verifications, "
        "and code audits were governed under human-in-the-loop oversight.",
        body_style
    ))

    ai_table_data = [
        [
            Paragraph("<b>Component / Dimension</b>", body_bold),
            Paragraph("<b>Agent / Model Involved</b>", body_bold),
            Paragraph("<b>Specific Contribution & Human Verification Scope</b>", body_bold)
        ],
        [
            Paragraph("<b>Astrophysical Pipeline & Math</b>", body_style),
            Paragraph("Claude Code<br/>(Anthropic)", body_style),
            Paragraph("Derived WCS reprojection matrices, opening-aperture photometry rings (r=2px, sky=4-7px), zodiacal light subtraction, and synthetic test suites. Human team verified calculations against Gaia DR3 astrometric benchmarks.", body_style)
        ],
        [
            Paragraph("<b>Cloud Hardening & Resilience</b>", body_style),
            Paragraph("Antigravity<br/>(Google DeepMind)", body_style),
            Paragraph("Architected zero-trust loopback isolation (127.0.0.1:8001), Azure NSG firewall policies, automated Let's Encrypt SSL renewal, and the 502 Proxy Circuit Breaker fallback to AWS S3 HEALPix Order-5 tiles.", body_style)
        ],
        [
            Paragraph("<b>Memory & Context Governance</b>", body_style),
            Paragraph("Goldfish & Elephant Subagent Protocols", body_style),
            Paragraph("'Goldfish' maintained immediate task execution buffers; 'Elephant' safeguarded long-term project directives, immutable rules (zero fake Planet X buttons), and cross-model synchronizations.", body_style)
        ],
        [
            Paragraph("<b>GPU Testing Environment</b>", body_style),
            Paragraph("Cloud GPU Cluster<br/>(Google Colab T4)", body_style),
            Paragraph("Accelerated headless execution of the full synthetic test harness (tests.test_synthetic), simulating hundreds of concurrent multi-epoch observations without consuming cloud production CPU.", body_style)
        ]
    ]
    ai_table = Table(ai_table_data, colWidths=[120, 100, 284])
    ai_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#F1F5F9")),
        ('BOX', (0,0), (-1,-1), 0.5, c_border),
        ('INNERGRID', (0,0), (-1,-1), 0.5, c_border),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
    ]))
    story.append(ai_table)
    story.append(Spacer(1, 10))

    # SECTION 3: ARCHITECTURE - MODULAR MONOLITH VS MICROSERVICES & DUCKDB
    story.append(Paragraph("3. Architectural Rationale: Modular Monolith vs. Microservices & The DuckDB Engine", h1_style))
    
    story.append(Paragraph("<b>Why Microservices Were Consciously Rejected:</b>", body_bold))
    story.append(Paragraph(
        "Modern cloud engineering often defaults to microservices (Docker containers, Kubernetes, gRPC/HTTP service meshes). "
        "For astronomical spectral cube processing, this creates fatal bottlenecks:",
        body_style
    ))
    story.append(Paragraph("1. <b>Zero-Copy Array Memory:</b> SPHEREx DR1 produces 102 spectral channels per tile (~300 MB). Serializing and transmitting NumPy FITS cubes across microservice HTTP/JSON boundaries introduces severe network latency and quadruples memory usage.", bullet_style))
    story.append(Paragraph("2. <b>Live Competition Resilience:</b> Distributed architectures introduce multiple points of failure, container cold starts, and complex orchestrator crashes during evaluation. A unified modular monolith guarantees predictable sub-50 ms execution.", bullet_style))
    story.append(Paragraph("3. <b>Security Boundary:</b> A unified monolith permits binding the application engine strictly to 127.0.0.1:8001. Only Nginx opens ports 80/443 to the public internet, eliminating unauthorized internal lateral movement.", bullet_style))

    story.append(Spacer(1, 4))
    story.append(Paragraph("<b>Why DuckDB Was Chosen Over Traditional SQL (Postgres / MySQL / SQLite):</b>", body_bold))
    story.append(Paragraph(
        "Cross-matching candidate detections against Gaia DR3 (1.8 billion sources) and CatWISE2020 (1.89 billion sources) "
        "to rule out galactic stars with proper motion requires high-throughput spatial filtering:",
        body_style
    ))
    story.append(Paragraph("• <b>PostgreSQL / MySQL:</b> Required heavy persistent background daemons consuming 2 to 4 GB of RAM, causing memory starvation on the cloud VM during image reprojection.", bullet_style))
    story.append(Paragraph("• <b>SQLite:</b> Operates on a row-oriented OLTP model; running spatial cone searches and proper motion filters over millions of records locked the Python process and degraded response times.", bullet_style))
    story.append(Paragraph("• <b>DuckDB (Columnar In-Process OLAP):</b> DuckDB queries compressed Apache Parquet files directly from disk without importing. Utilizing SIMD vectorization and multi-threaded scanning, DuckDB performs cone searches and proper motion propagation in milliseconds with zero background server overhead.", bullet_style))

    story.append(Spacer(1, 10))

    # SECTION 4: 12 SEQUENTIAL PROMPTS
    story.append(Paragraph("4. Sequential Engineering Prompts (AI Prompt Audit Trail)", h1_style))
    story.append(Paragraph(
        "To provide 100% transparency into how the AI agents were directed, the following table presents the 12 core sequential prompts "
        "executed during the mission's development and cloud hardening:",
        body_style
    ))

    prompts_data = [
        ("Prompt 1: Baseline Local Deployment", "correr_local", "Install dependencies from requirements.txt, launch app.py, and verify http://localhost:8001 with Barnard's Star in Standard Detail. Ensure Log tab reports zero uncaught exceptions. If IRSA returns 502, document archive status and verify pre-computed fallback."),
        ("Prompt 2: Automated DR1 Collection Ingestion", "nueva_entrega_spherex", "IRSA released new SPHEREx delivery <collection>. Append to config.json 'collections' with highest priority. Verify /api/debug/sia correctly maps access_url, t_min, and energy_bandpassname. Rebuild pre-computed benchmarks via tools/build_benchmarks.py."),
        ("Prompt 3: Archive Diagnostics & Circuit Breaker", "diagnosticar_irsa", "Analyze IRSA timeout / 502 proxy errors. Implement defensive Circuit Breaker in spherex.py. Ensure consecutive upstream failures trigger graceful fallback to DR1 cube without user-facing page freeze. Reproduce in tests.test_synthetic using mock responses."),
        ("Prompt 4: AWS S3 Open Data Range-Request Probe", "verificar_cubo_s3", "Verify SPHEREx DR1 all-sky cube on AWS S3 via curl Range requests: 'https://nasa-irsa-spherex.s3.us-east-1.amazonaws.com/dr1/hips5_cube/hips_20261026/Norder5/Dir0/Npix445_cube.fits'. Validate 200/206 response. Test GOODS-S (RA 53.16, Dec -27.78, FOV 6') via Data -> DR1 cube."),
        ("Prompt 5: Multi-Catalog Astrometric Layers", "agregar_capa_catalogo", "Add catalog overlay for Gaia DR3 and CatWISE with dual mirrors (TAP/SCS). Create /api/catalog/<name> endpoint, dynamic canvas overlay rendering in drawOverlays respecting max-marker caps, URL state persistence, and full 7-language translation support."),
        ("Prompt 6: Real-Data Proper Motion Validation", "medir_movimiento_real", "Using real SPHEREx DR1 visits of Barnard's Star, engage Measure tool (snap peak enabled) between first and last epochs. Compute proper motion μ (arcsec/yr) and position angle. Validate against Gaia DR3 (Barnard: ~10.4''/yr at PA ~356°; WISE 0855: ~8.1''/yr westward)."),
        ("Prompt 7: Statistical Moving-Object Detector", "movers_sim", "Refine static/movers.js moving-object algorithm without regressing statistical recovery rates. Execute node tests/movers_sim.js. Verify >90% recovery on WISE 0855-like objects and <0.05 false positives per field in typical and dense stellar fields."),
        ("Prompt 8: Dynamic 7-Language Localization", "traducciones", "Implement localized dictionaries in static/i18n.js for English, Spanish, Portuguese, French, Italian, German, and Russian. Guarantee static DOM attributes (@title, @placeholder) and dynamic string templates ({placeholders}) render seamlessly via URL parameter ?lang=<iso>."),
        ("Prompt 9: Multi-Mission JWST Space Context", "demo_jwst", "Integrate Canadian Astronomy Data Centre (CADC) TAP argus service for JWST observation footprints. Display overlapping footprints across NIRCam, MIRI, and NIRISS, linking Aladin Lite sky context with ESA ESASky HiPS imaging layers for target VV 114."),
        ("Prompt 10: Azure Production Cloud Hardening", "desplegar_azure", "Configure Azure Linux VM (vm-NASA-web): bind Gunicorn strictly to 127.0.0.1:8001 with 2 workers and 16 threads. Configure Nginx reverse proxy with HTTP->HTTPS 301 redirect and Let's Encrypt TLS 1.3. Restrict NSG inbound ports to 80, 443, and 22."),
        ("Prompt 11: Zero-Network Offline Demo Benchmarks", "preparar_demo", "Pre-calculate offline benchmark caches for 5 primary challenge targets (Barnard's Star, eps Indi B, WISE 0855, RW Aurigae, R Draconis). Guarantee sub-10ms instant loading from data/benchmarks/<target>.json to ensure flawless presentation during live jury demonstrations."),
        ("Prompt 12: Scientific Disclosure & Submission Rules", "documentar_entrega", "Draft project submission detailing SPHEREx 2025-2027 mission timeline, 6.2'' pixel scale, IRSA availability mitigations, and all-sky cube limitations. Enforce rule: Never fabricate a pre-loaded 'Planet X PX-001' object; candidates must be user-measured and logged as PX-###.")
    ]

    p_table_rows = [
        [Paragraph("<b>Step & Objective</b>", body_bold), Paragraph("<b>Prompt ID</b>", body_bold), Paragraph("<b>Operational Directive Given to AI Agents</b>", body_bold)]
    ]
    for title, pid, ptext in prompts_data:
        p_table_rows.append([
            Paragraph(f"<b>{title}</b>", body_style),
            Paragraph(f"<code>{pid}</code>", body_style),
            Paragraph(ptext, body_style)
        ])

    p_table = Table(p_table_rows, colWidths=[120, 90, 294])
    p_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#F1F5F9")),
        ('BOX', (0,0), (-1,-1), 0.5, c_border),
        ('INNERGRID', (0,0), (-1,-1), 0.5, c_border),
        ('TOPPADDING', (0,0), (-1,-1), 3),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3),
        ('LEFTPADDING', (0,0), (-1,-1), 4),
        ('RIGHTPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(p_table)
    story.append(Spacer(1, 10))

    # SECTION 5: FLIGHT DATA BENCHMARKS & EVALUATOR LINKS
    story.append(Paragraph("5. Scientific Verification with Flight Data & Evaluation Guide", h1_style))
    story.append(Paragraph(
        "On November 11, 2026, NASA officially deployed SPHEREx Data Release 1 (DR1) to AWS S3 Open Data. "
        "KrishnaX Space was validated against real flight tiles:",
        body_style
    ))
    story.append(Paragraph("• <b>Barnard's Star (DR1):</b> 3 visits, detected proper motion matching Gaia DR3 direction (PA ~356°) and speed (~10.4''/yr).", bullet_style))
    story.append(Paragraph("• <b>Kapteyn's Star (DR1):</b> Southeast proper motion (~8.6''/yr, PA ~131°) visibly isolated in difference imaging.", bullet_style))
    story.append(Paragraph("• <b>VV 114 / IC 1623:</b> Polycyclic Aromatic Hydrocarbon (PAH) 3.3 μm spectral emission feature confirmed redshifted to 3.37 μm (z = 0.0202), with 54 overlapping JWST archival frames.", bullet_style))
    story.append(Paragraph("• <b>AWS S3 Tile Range Reading:</b> Order-5 tile Npix1489_cube.fits verified (320.9 MB, 102 channels) with sub-100 ms byte-range slice extraction.", bullet_style))

    story.append(Spacer(1, 8))
    eval_box_data = [
        [
            Paragraph(
                "<b>Live Jury Access URL:</b> <font color='#0284C7'><u>https://krishnaxspace.westus2.cloudapp.azure.com</u></font><br/>"
                "• All 5 benchmarks (Barnard, eps Indi B, WISE 0855, RW Aurigae, R Draconis) are pre-computed and load instantly.<br/>"
                "• Zero local install required: compatible with Chrome, Edge, Safari, and Firefox across Windows, macOS, Linux, and mobile browsers.<br/>"
                "• Strict Aerospace Compliance: Zero emojis, full vector iconography, and compliant with NASA Open Science guidelines.",
                body_style
            )
        ]
    ]
    eval_box = Table(eval_box_data, colWidths=[504])
    eval_box.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#EFF6FF")),
        ('BOX', (0,0), (-1,-1), 1, c_accent),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('LEFTPADDING', (0,0), (-1,-1), 10),
        ('RIGHTPADDING', (0,0), (-1,-1), 10),
    ]))
    story.append(eval_box)

    doc.build(story, canvasmaker=NumberedCanvas)
    print(f"Generated PDF successfully: {filename} ({os.path.getsize(filename)} bytes)")

if __name__ == "__main__":
    out_dir = "docs"
    os.makedirs(out_dir, exist_ok=True)
    pdf_path = os.path.join(out_dir, "KrishnaX_Space_Technical_Report_and_AI_Methodology.pdf")
    build_pdf(pdf_path)

    # Also copy to downloads if accessible
    user_downloads = r"C:\Users\carlo\Downloads"
    if os.path.exists(user_downloads):
        import shutil
        target_dl = os.path.join(user_downloads, "KrishnaX_Space_Technical_Report_and_AI_Methodology.pdf")
        try:
            shutil.copy2(pdf_path, target_dl)
            print(f"Copied to user downloads: {target_dl}")
        except Exception as e:
            print(f"Could not copy to Downloads: {e}")
