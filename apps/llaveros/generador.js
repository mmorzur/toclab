
    // =========================================================================
    // ESTADO GLOBAL DE LA APLICACIÓN
    // =========================================================================
    let state = {
      items: [
        { id: 1, name: 'Miguel Ángel', department: 'Tecnología' },
        { id: 2, name: 'Estela', department: 'Tecnología' },
        { id: 3, name: 'Francisco Javier', department: 'Tecnología' },
        { id: 4, name: 'María Carmen', department: 'Tecnología' }
      ],
      selectedIndex: 0,
      schoolName: 'IES LOS COLEGIALES',
      brandColor: '#0e4914',
      physicalWidthMm: 65,
      includeRing: true,
      autoWrap: true,
      activeTab: 'bulk'
    };

    // =========================================================================
    // UTILIDADES DE FORMATO Y TEXTO
    // =========================================================================
    function escapeXml(unsafe) {
      return String(unsafe)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
    }

    function slugifyFilename(text) {
      return text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    }

    function showToast(message) {
      const banner = document.getElementById('toastBanner');
      const msgEl = document.getElementById('toastMessage');
      msgEl.textContent = message;
      banner.classList.remove('opacity-0');
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => {
        banner.classList.add('opacity-0');
      }, 3000);
    }

    /**
     * Divide un nombre compuesto en 2 líneas equilibradas si corresponde
     */
    function splitNameLines(rawName, allowWrap) {
      const clean = rawName.trim().toUpperCase();
      if (!clean) return ['NOMBRE'];
      if (!allowWrap || !clean.includes(' ')) return [clean];

      const words = clean.split(/\s+/);
      if (words.length === 1) return [clean];

      // Si son 2 palabras (ej: "MIGUEL ÁNGEL"), siempre dividir en 2 líneas si supera 7 caracteres
      if (words.length === 2) {
        if (clean.length >= 8) {
          return [words[0], words[1]];
        }
        return [clean];
      }

      // Para 3 o más palabras, buscar el punto de corte más equilibrado en longitud
      let bestSplit = 1;
      let minDiff = Infinity;
      for (let i = 1; i < words.length; i++) {
        const line1 = words.slice(0, i).join(' ');
        const line2 = words.slice(i).join(' ');
        const diff = Math.abs(line1.length - line2.length);
        if (diff < minDiff) {
          minDiff = diff;
          bestSplit = i;
        }
      }
      return [
        words.slice(0, bestSplit).join(' '),
        words.slice(bestSplit).join(' ')
      ];
    }

    // =========================================================================
    // MOTOR DE GENERACIÓN VECTORIAL SVG DEL LLAVERO
    // =========================================================================
    function generateKeychainSVG(item, options = {}) {
      const {
        schoolName = state.schoolName,
        brandColor = state.brandColor,
        physicalWidthMm = state.physicalWidthMm,
        includeRing = state.includeRing,
        autoWrap = state.autoWrap,
        isThumbnail = false
      } = options;

      const white = '#ffffff';
      const deptText = (item.department || 'TECNOLOGÍA').trim().toUpperCase();
      const schoolText = (schoolName || 'IES LOS COLEGIALES').trim().toUpperCase();
      const nameLines = splitNameLines(item.name || 'NOMBRE', autoWrap);

      // Cálculo dinámico del tamaño de fuente del departamento (zona derecha superior: x=512..912 -> ancho útil 395px)
      const deptMaxW = 390;
      const deptBaseSize = 74;
      const deptEstimatedW = deptText.length * deptBaseSize * 0.49;
      const deptFontSize = deptEstimatedW > deptMaxW
        ? Math.max(34, Math.floor(deptMaxW / (deptText.length * 0.49)))
        : deptBaseSize;

      // Grosor del contorno exterior verde alrededor de las letras del departamento
      const deptHaloStroke = Math.max(22, Math.round(deptFontSize * 0.44));

      // Cálculo dinámico del tamaño de fuente del nombre (caja verde derecha: x=510..916 -> ancho 406px, alto 205px)
      const nameMaxW = 392;
      let nameSvgMarkup = '';

      if (nameLines.length === 1) {
        const line = nameLines[0];
        const baseSize = 128;
        const estW = line.length * baseSize * 0.51;
        const fontSize = estW > nameMaxW
          ? Math.max(46, Math.floor(nameMaxW / (line.length * 0.51)))
          : baseSize;
        // Centrado óptico vertical dentro de y=482..692 (centro y=587)
        const baselineY = 587 + Math.round(fontSize * 0.36);
        nameSvgMarkup = `
          <text
            x="714"
            y="${baselineY}"
            text-anchor="middle"
            fill="${white}"
            font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
            font-weight="700"
            font-size="${fontSize}"
            letter-spacing="1"
          >${escapeXml(line)}</text>
        `;
      } else {
        const maxChars = Math.max(nameLines[0].length, nameLines[1].length);
        const baseSize = 94;
        const estW = maxChars * baseSize * 0.51;
        const fontSize = estW > nameMaxW
          ? Math.max(40, Math.floor(nameMaxW / (maxChars * 0.51)))
          : baseSize;

        const lineGap = Math.round(fontSize * 1.04);
        const centerY = 590;
        const y1 = Math.round(centerY - lineGap * 0.5 + fontSize * 0.34);
        const y2 = Math.round(centerY + lineGap * 0.5 + fontSize * 0.34);

        nameSvgMarkup = `
          <text
            x="714"
            y="${y1}"
            text-anchor="middle"
            fill="${white}"
            font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
            font-weight="700"
            font-size="${fontSize}"
            letter-spacing="1"
          >${escapeXml(nameLines[0])}</text>
          <text
            x="714"
            y="${y2}"
            text-anchor="middle"
            fill="${white}"
            font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
            font-weight="700"
            font-size="${fontSize}"
            letter-spacing="1"
          >${escapeXml(nameLines[1])}</text>
        `;
      }

      // Escala del texto del centro educativo (banner inferior x=65..935 -> ancho 870px)
      const schoolMaxW = 860;
      const schoolBaseSize = 72;
      const schoolEstW = schoolText.length * schoolBaseSize * 0.50;
      const schoolFontSize = schoolEstW > schoolMaxW
        ? Math.max(36, Math.floor(schoolMaxW / (schoolText.length * 0.50)))
        : schoolBaseSize;
      const schoolBaselineY = 776 + Math.round(schoolFontSize * 0.35);

      // Dimensiones físicas en mm (relación de aspecto 1000 x 900 -> 1 : 0.9)
      const widthAttr = isThumbnail ? '100%' : `${physicalWidthMm}mm`;
      const heightAttr = isThumbnail ? '100%' : `${(physicalWidthMm * 0.9).toFixed(2)}mm`;

      // ID único para evitar colisiones de clipPath cuando hay múltiples SVGs en el DOM
      const uid = `kc_${item.id}_${Math.random().toString(36).slice(2, 7)}`;

      // Rejilla de ventanas blancas del edificio (8 columnas x 6 filas) recortadas al tejado
      const winCols = 8;
      const winRows = 6;
      const startX = 98;
      const colW = 42;
      const colGap = 8;
      const bottomY = 690;
      const rowH = 58;
      const rowGap = 8;

      let windowsRects = '';
      for (let r = 0; r < winRows; r++) {
        const y = bottomY - (r + 1) * rowH - r * rowGap;
        for (let c = 0; c < winCols; c++) {
          // Columnas 7 y 8 solo tienen 3 filas (altura media del edificio)
          if (c >= 6 && r >= 3) continue;
          // Columnas 5 y 6 tienen hasta 4 filas
          if (c >= 4 && r >= 4) continue;
          const x = startX + c * (colW + colGap);
          windowsRects += `<rect x="${x}" y="${y}" width="${colW}" height="${rowH}" />`;
        }
      }

      return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 900" width="${widthAttr}" height="${heightAttr}">
  <defs>
    <!-- Recorte interior del tejado a dos aguas del edificio -->
    <clipPath id="${uid}_building_clip">
      <polygon points="98,690 98,472 214,344 296,426 392,402 392,472 498,472 498,690" />
    </clipPath>
  </defs>

  <!-- ===================================================================== -->
  <!-- CAPA 1: SILUETA EXTERIOR VERDE (CONTORNO DE CORTE / BASE DEL LLAVERO) -->
  <!-- ===================================================================== -->
  <g id="capa_base_verde">
    ${includeRing ? `<circle cx="452" cy="192" r="74" fill="${brandColor}" />` : ''}

    <!-- Contorno exterior del birrete -->
    <path
      d="M 142,254 L 306,184 Q 318,179 330,184 L 512,260 Q 534,270 534,292 Q 534,312 514,320 L 484,332 L 494,455 L 50,455 L 50,446 L 160,326 L 142,316 Q 124,304 124,284 Q 124,264 142,254 Z"
      fill="${brandColor}"
    />

    <!-- Cuerpo principal izquierdo (edificio) y bloque derecho -->
    <path
      d="M 50,450 L 490,450 L 932,450 Q 956,450 956,474 L 956,705 L 50,705 Z"
      fill="${brandColor}"
    />

    <!-- Base inferior redondeada para IES LOS COLEGIALES -->
    <rect x="28" y="688" width="944" height="168" rx="34" fill="${brandColor}" />

    <!-- Halo verde orgánico abrazando el texto del departamento -->
    <rect x="492" y="405" width="424" height="58" rx="14" fill="${brandColor}" />
    <text
      x="712"
      y="436"
      text-anchor="middle"
      fill="${brandColor}"
      stroke="${brandColor}"
      stroke-width="${deptHaloStroke}"
      stroke-linejoin="round"
      stroke-linecap="round"
      font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
      font-weight="700"
      font-size="${deptFontSize}"
      letter-spacing="1"
    >${escapeXml(deptText)}</text>
  </g>

  <!-- ===================================================================== -->
  <!-- CAPA 2: ESTRUCTURA INTERNA BLANCA Y VENTANAS DEL EDIFICIO             -->
  <!-- ===================================================================== -->
  <g id="capa_blanca_estructura">
    ${includeRing ? `<circle cx="452" cy="192" r="32" fill="${white}" />` : ''}

    <!-- Marco blanco continuo: borde izquierdo del edificio, contorno derecho y cartela inferior -->
    <path
      d="M 66,705 L 66,466 L 212,310 L 300,400 L 418,370 L 418,466 L 928,466 Q 940,466 940,478 L 940,705 Z"
      fill="${white}"
    />

    <!-- Cartela blanca inferior del centro educativo -->
    <rect x="46" y="702" width="908" height="136" rx="20" fill="${white}" />

    <!-- Fachada verde interior del edificio -->
    <polygon
      points="82,694 82,472 214,328 296,412 406,385 406,472 504,472 504,694"
      fill="${brandColor}"
    />

    <!-- Ventanas blancas del edificio recortadas al tejado -->
    <g fill="${white}" clip-path="url(#${uid}_building_clip)">
      ${windowsRects}
    </g>

    <!-- Caja verde interior donde va el nombre del docente/alumno -->
    <rect x="502" y="478" width="424" height="218" fill="${brandColor}" />
  </g>

  <!-- ===================================================================== -->
  <!-- CAPA 3: BIRRETE DE GRADUACIÓN Y BORLA                                 -->
  <!-- ===================================================================== -->
  <g id="capa_birrete">
    <!-- Base inferior del birrete (borde blanco + relleno verde) -->
    <polygon points="212,312 292,418 424,386 424,326 330,362" fill="${white}" />
    <polygon points="228,318 296,408 414,378 414,334 330,368" fill="${brandColor}" />

    <!-- Tablero superior en rombo del birrete (borde blanco + relleno verde) -->
    <polygon points="154,278 316,202 510,284 330,362" fill="${white}" />
    <polygon points="172,278 316,213 492,284 330,350" fill="${brandColor}" />

    <!-- Halo blanco de la borla para separarla limpiamente del edificio -->
    <circle cx="320" cy="278" r="13" fill="${white}" />
    <path
      d="M 320,278 L 448,322 L 448,365"
      stroke="${white}"
      stroke-width="11"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M 448,350 C 463,350 470,362 465,374 L 483,454 C 486,466 473,474 448,474 C 423,474 410,466 413,454 L 431,374 C 426,362 433,350 448,350 Z"
      fill="${white}"
    />

    <!-- Borla verde interior -->
    <circle cx="448" cy="366" r="12" fill="${brandColor}" />
    <path
      d="M 441,376 L 455,376 L 472,454 Q 448,463 424,454 Z"
      fill="${brandColor}"
    />
    <!-- Detalle de flecos blancos de la borla -->
    <line x1="442" y1="392" x2="437" y2="452" stroke="${white}" stroke-width="2.5" stroke-linecap="round" />
    <line x1="454" y1="392" x2="459" y2="452" stroke="${white}" stroke-width="2.5" stroke-linecap="round" />
  </g>

  <!-- ===================================================================== -->
  <!-- CAPA 4: TEXTOS (DEPARTAMENTO, NOMBRE Y CENTRO)                        -->
  <!-- ===================================================================== -->
  <g id="capa_textos">
    <!-- Departamento en blanco sobre su halo verde -->
    <text
      x="712"
      y="436"
      text-anchor="middle"
      fill="${white}"
      font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
      font-weight="700"
      font-size="${deptFontSize}"
      letter-spacing="1"
    >${escapeXml(deptText)}</text>

    <!-- Nombre del titular -->
    ${nameSvgMarkup}

    <!-- Nombre del instituto en la cartela blanca inferior -->
    <text
      x="500"
      y="${schoolBaselineY}"
      text-anchor="middle"
      fill="${brandColor}"
      font-family="'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif"
      font-weight="700"
      font-size="${schoolFontSize}"
      letter-spacing="2"
    >${escapeXml(schoolText)}</text>
  </g>
</svg>`;
    }

    // =========================================================================
    // PARSEO Y SINCRONIZACIÓN DE DATOS
    // =========================================================================
    function syncTextareaFromItems() {
      const textarea = document.getElementById('bulkTextarea');
      textarea.value = state.items
        .map(it => `${it.name}; ${it.department}`)
        .join('\n');
    }

    function handleBulkTextChange() {
      const raw = document.getElementById('bulkTextarea').value;
      const lines = raw.split(/\r?\n/);
      const parsed = [];
      let lastDept = 'Tecnología';

      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return;

        // Detectar separador (; , tab | o guion rodeado de espacios)
        let parts;
        if (trimmed.includes(';')) {
          parts = trimmed.split(';');
        } else if (trimmed.includes('\t')) {
          parts = trimmed.split('\t');
        } else if (trimmed.includes(',')) {
          parts = trimmed.split(',');
        } else if (trimmed.includes('|')) {
          parts = trimmed.split('|');
        } else if (trimmed.includes(' - ')) {
          parts = trimmed.split(' - ');
        } else {
          parts = [trimmed];
        }

        const name = (parts[0] || '').trim();
        const dept = (parts[1] || '').trim() || lastDept;
        if (parts[1] && parts[1].trim()) {
          lastDept = parts[1].trim();
        }

        if (name) {
          parsed.push({
            id: idx + 1,
            name,
            department: dept
          });
        }
      });

      state.items = parsed;
      if (state.selectedIndex >= state.items.length) {
        state.selectedIndex = Math.max(0, state.items.length - 1);
      }
      renderAll();
    }

    function switchInputTab(tab) {
      state.activeTab = tab;
      const bulkView = document.getElementById('bulkInputView');
      const tableView = document.getElementById('tableInputView');

      if (tab === 'bulk') {
        syncTextareaFromItems();
        bulkView.classList.remove('hidden');
        tableView.classList.add('hidden');
      } else {
        renderIndividualRows();
        bulkView.classList.add('hidden');
        tableView.classList.remove('hidden');
      }
    }

    function renderIndividualRows() {
      const container = document.getElementById('individualRowsContainer');
      if (state.items.length === 0) {
        container.innerHTML = `<p>No hay llaveros en la lista. Añade uno nuevo debajo.</p>`;
        return;
      }

      container.innerHTML = state.items.map((item, idx) => `
        <div class="${idx === state.selectedIndex ? 'selected' : ''}">
          <span>${idx + 1}</span>
          <input
            type="text"
            value="${escapeXml(item.name)}"
            aria-label="Nombre ${idx + 1}" placeholder="Nombre"
            onfocus="selectItem(${idx})"
            oninput="updateIndividualRow(${idx}, 'name', this.value)"
          />
          <input
            type="text"
            value="${escapeXml(item.department)}"
            aria-label="Departamento ${idx + 1}" placeholder="Departamento"
            onfocus="selectItem(${idx})"
            oninput="updateIndividualRow(${idx}, 'department', this.value)"
          />
          <button
            onclick="deleteRow(${idx})"
            title="Eliminar"
          >
            <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      `).join('');
    }

    function updateIndividualRow(index, field, value) {
      if (!state.items[index]) return;
      state.items[index][field] = value;
      syncTextareaFromItems();
      renderPreviewAndGallery();
    }

    function addNewRow() {
      const lastDept = state.items.length > 0
        ? state.items[state.items.length - 1].department
        : 'Tecnología';
      state.items.push({
        id: Date.now(),
        name: 'Nuevo Docente',
        department: lastDept
      });
      state.selectedIndex = state.items.length - 1;
      syncTextareaFromItems();
      renderAll();
    }

    function deleteRow(index) {
      state.items.splice(index, 1);
      if (state.selectedIndex >= state.items.length) {
        state.selectedIndex = Math.max(0, state.items.length - 1);
      }
      syncTextareaFromItems();
      renderAll();
    }

    function loadSampleData() {
      state.items = [
        { id: 1, name: 'Miguel Ángel', department: 'Tecnología' },
        { id: 2, name: 'Estela', department: 'Tecnología' },
        { id: 3, name: 'Antonio José', department: 'Tecnología' },
        { id: 4, name: 'Beatriz', department: 'Física y Química' },
        { id: 5, name: 'Roberto', department: 'Matemáticas' },
        { id: 6, name: 'Carmen María', department: 'Biología' }
      ];
      state.selectedIndex = 0;
      syncTextareaFromItems();
      renderAll();
      showToast('Listado de ejemplo cargado');
    }

    function clearAllData() {
      state.items = [];
      state.selectedIndex = 0;
      syncTextareaFromItems();
      renderAll();
      showToast('Listado vaciado');
    }

    // =========================================================================
    // ACTUALIZACIÓN DE AJUSTES Y RENDERIZADO DE UI
    // =========================================================================
    function syncColorInputs(source) {
      const picker = document.getElementById('brandColorPicker');
      const hex = document.getElementById('brandColorHex');
      if (source === 'picker') {
        hex.value = picker.value;
        state.brandColor = picker.value;
      } else {
        const val = hex.value.trim();
        if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
          picker.value = val;
          state.brandColor = val;
        }
      }
      renderPreviewAndGallery();
    }

    function updateSettings() {
      state.schoolName = document.getElementById('schoolNameInput').value;
      const w = parseFloat(document.getElementById('physicalWidthInput').value);
      state.physicalWidthMm = (!isNaN(w) && w >= 10) ? w : 65;
      state.includeRing = document.getElementById('includeRingCheckbox').checked;
      state.autoWrap = document.getElementById('autoWrapCheckbox').checked;

      document.getElementById('dimensionsReadout').textContent =
        `${state.physicalWidthMm.toFixed(1)} × ${(state.physicalWidthMm * 0.9).toFixed(1)} mm`;

      renderPreviewAndGallery();
    }

    function selectItem(index) {
      state.selectedIndex = index;
      renderPreviewAndGallery();
      // Actualizar el resaltado sin sustituir el campo que acaba de recibir el foco.
      if (state.activeTab === 'table') {
        document.querySelectorAll('#individualRowsContainer > div').forEach((row, i) => {
          row.classList.toggle('selected', i === index);
        });
      }
    }

    function renderAll() {
      const count = state.items.length;
      document.getElementById('itemCountPill').textContent = `${count} ${count === 1 ? 'llavero' : 'llaveros'}`;
      document.getElementById('zipCountBadge').textContent = count;

      if (state.activeTab === 'table') {
        renderIndividualRows();
      }
      renderPreviewAndGallery();
    }

    function renderPreviewAndGallery() {
      const mainContainer = document.getElementById('mainPreviewContainer');
      const previewTitle = document.getElementById('previewTitle');
      const galleryGrid = document.getElementById('galleryGrid');

      if (state.items.length === 0) {
        previewTitle.textContent = 'Sin elementos en la lista';
        mainContainer.innerHTML = `
          <div>
            <p>Escribe al menos un nombre en la lista</p>
            <p>Ejemplo: Miguel Ángel; Tecnología</p>
          </div>
        `;
        galleryGrid.innerHTML = '';
        return;
      }

      const activeItem = state.items[state.selectedIndex] || state.items[0];
      previewTitle.textContent = `${activeItem.name} · ${activeItem.department}`;
      mainContainer.innerHTML = generateKeychainSVG(activeItem, { isThumbnail: true });

      // Renderizar galería de miniaturas
      galleryGrid.innerHTML = state.items.map((item, idx) => {
        const isSelected = idx === state.selectedIndex;
        const thumbSvg = generateKeychainSVG(item, { isThumbnail: true });
        return `
          <div
            onclick="selectItem(${idx})"
            class="tile ${isSelected ? 'selected' : ''}" tabindex="0" role="group"
            aria-label="${escapeXml(item.name)}"
            onkeydown="if(event.target === this && (event.key === 'Enter' || event.key === ' ')){event.preventDefault(); this.click(); document.querySelectorAll('#galleryGrid .tile')[${idx}].focus()}"
          >
            <div class="thumbnail">
              ${thumbSvg}
            </div>
            <div class="tile-info">
              <div>
                <p>${escapeXml(item.name)}</p>
                <p>${escapeXml(item.department)}</p>
              </div>
              <button
                onclick="event.stopPropagation(); downloadSingleByIndex(${idx})"
                title="Descargar SVG individual"
              >
                <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    // =========================================================================
    // FUNCIONES DE EXPORTACIÓN Y DESCARGA (INDIVIDUAL, ZIP Y PLANCHA ÚNICA)
    // =========================================================================
    function triggerBlobDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function downloadSingleByIndex(index) {
      const item = state.items[index];
      if (!item) return;
      const svgContent = generateKeychainSVG(item, { isThumbnail: false });
      const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
      const padded = String(index + 1).padStart(2, '0');
      const fileName = `${padded}_${slugifyFilename(item.department)}_${slugifyFilename(item.name)}.svg`;
      triggerBlobDownload(blob, fileName);
      showToast(`Descargado: ${fileName}`);
    }

    function downloadSelectedSvg() {
      if (state.items.length === 0) {
        showToast('Añade al menos un nombre antes de descargar');
        return;
      }
      downloadSingleByIndex(state.selectedIndex);
    }

    function copySelectedSvgCode() {
      if (state.items.length === 0) return;
      const item = state.items[state.selectedIndex];
      const svgCode = generateKeychainSVG(item, { isThumbnail: false });

      const tempArea = document.createElement('textarea');
      tempArea.value = svgCode;
      document.body.appendChild(tempArea);
      tempArea.select();
      try {
        document.execCommand('copy');
        showToast('Código SVG copiado al portapapeles');
      } catch (err) {
        showToast('No se pudo copiar el código SVG');
      }
      document.body.removeChild(tempArea);
    }

    /**
     * Empaqueta todos los SVGs individuales en un archivo .ZIP
     */
    async function downloadAllZip() {
      if (state.items.length === 0) {
        showToast('No hay llaveros para exportar');
        return;
      }

      if (typeof JSZip === 'undefined') {
        showToast('Error al cargar el módulo ZIP');
        return;
      }

      const zip = new JSZip();
      const folder = zip.folder('Llaveros_SVG_IES_Los_Colegiales');

      state.items.forEach((item, idx) => {
        const svgContent = generateKeychainSVG(item, { isThumbnail: false });
        const padded = String(idx + 1).padStart(2, '0');
        const fileName = `${padded}_${slugifyFilename(item.department)}_${slugifyFilename(item.name)}.svg`;
        folder.file(fileName, svgContent);
      });

      const content = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(content, 'Llaveros_IES_Los_Colegiales_SVG.zip');
      showToast(`ZIP generado con ${state.items.length} archivos SVG`);
    }

    /**
     * Genera un único archivo SVG con todos los llaveros dispuestos en cuadrícula
     * (ideal para corte láser en LightBurn / CorelDRAW o laminadores 3D)
     */
    function downloadCombinedSheet() {
      if (state.items.length === 0) {
        showToast('No hay llaveros para generar la plancha');
        return;
      }

      const cols = Math.min(4, state.items.length);
      const rows = Math.ceil(state.items.length / cols);
      const cellW = 1000;
      const cellH = 900;
      const gap = 60;

      const totalViewW = cols * cellW + (cols - 1) * gap;
      const totalViewH = rows * cellH + (rows - 1) * gap;

      const totalPhysicalW = (cols * state.physicalWidthMm + (cols - 1) * (state.physicalWidthMm * 0.06)).toFixed(2);
      const totalPhysicalH = (totalPhysicalW * (totalViewH / totalViewW)).toFixed(2);

      let embeddedItems = '';
      state.items.forEach((item, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const offsetX = col * (cellW + gap);
        const offsetY = row * (cellH + gap);

        // Extraemos el contenido interno de cada SVG individual para anidarlo en un <g transform>
        const fullSvg = generateKeychainSVG(item, { isThumbnail: false });
        const innerContent = fullSvg
          .replace(/^[\s\S]*?<svg[^>]*>/i, '')
          .replace(/<\/svg>\s*$/i, '');

        embeddedItems += `
          <g id="llavero_${idx + 1}_${slugifyFilename(item.name)}" transform="translate(${offsetX}, ${offsetY})">
            ${innerContent}
          </g>
        `;
      });

      const sheetSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalViewW} ${totalViewH}" width="${totalPhysicalW}mm" height="${totalPhysicalH}mm">
  ${embeddedItems}
</svg>`;

      const blob = new Blob([sheetSvg], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, `Plancha_${state.items.length}_Llaveros_IES_Los_Colegiales.svg`);
      showToast(`Plancha única con ${state.items.length} llaveros descargada`);
    }

    // =========================================================================
    // INICIALIZACIÓN
    // =========================================================================
    window.addEventListener('DOMContentLoaded', () => {
      syncTextareaFromItems();
      renderAll();
    });
  