// La plantilla carga este módulo solo en los simuladores que activan la vista de aula.
document.addEventListener('DOMContentLoaded', () => {
  const main = document.querySelector('main.simulator');
  const toolbar = main.querySelector('.simulator-toolbar');
  const actions = document.createElement('div');
  actions.className = 'display-actions';
  const projection = document.createElement('button');
  projection.type = 'button';
  projection.className = 'outline';
  projection.id = 'projection';
  projection.textContent = 'Proyección';
  projection.setAttribute('aria-pressed', 'false');
  actions.append(projection);
  const fullscreen = toolbar.querySelector('#fullscreen');
  if (fullscreen) actions.append(fullscreen);
  toolbar.append(actions);

  // Mover el gráfico original mantiene el marcador y los manejadores.
  const graph = main.querySelector('.graph-card, .phase-panel');
  const inspector = main.querySelector('.workbench .inspector');
  const origin = document.createComment('Posición del diagrama');
  const side = document.createElement('div');
  side.className = 'projection-side';
  projection.addEventListener('click', () => {
    const active = document.documentElement.classList.toggle('projecting');
    projection.setAttribute('aria-pressed', String(active));
    if (graph && inspector) {
      if (active) {
        graph.before(origin);
        inspector.before(side);
        side.append(graph, inspector);
      } else {
        origin.replaceWith(graph);
        side.replaceWith(inspector);
      }
    }
    toolbar.scrollIntoView({ block: 'start', behavior: 'instant' });
  });

  // Los bancos de motor generan algunos campos al cargar el documento.
  for (const input of main.querySelectorAll('.input-addon input')) {
    const unit = input.nextElementSibling;
    if (!unit || input.closest('label')) continue;
    if (!unit.id) unit.id = input.id + '-unit';
    const ids = [input.getAttribute('aria-describedby'), unit.id].filter(Boolean);
    input.setAttribute('aria-describedby', ids.join(' '));
  }

  // Con movimiento reducido se empieza en la velocidad más lenta. El usuario
  // conserva el control de la velocidad y todas las acciones paso a paso.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const speed of main.querySelectorAll('.transport select, .playback select')) {
      speed.selectedIndex = 0;
      speed.dispatchEvent(new Event('change'));
    }
  }
});
