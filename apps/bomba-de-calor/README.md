# Bomba de calor y máquina frigorífica

Simulador didáctico autónomo para Tecnología e Ingeniería II. Sirve el contenido de `dist/` bajo su propia ruta HTTP y abre `index.html`. Todos los recursos del módulo usan rutas relativas. El sitio no necesita instalación, servicios externos ni almacenamiento.

Para incorporarlo a TOC LAB, copia el contenido de `dist/` a una carpeta del catálogo y enlaza su `index.html`, o enlaza directamente el sitio desplegado si el público coincide. `model.mjs` expone `calculate(input)`, los escenarios de referencia y los rangos. `app.mjs` controla la representación y la interacción.

## Comprobación

- Invernadero (PAU Andalucía 2026/27, apartado 2, opción A): 4 kW × 5 h = 72 MJ. A 25 °C interior, con el 35 % de Carnot, el resultado de invierno (10 °C exterior) es COP 6,956833 y calor cedido 500,892 MJ. En verano (35 °C exterior), COP 10,43525 y calor extraído 751,338 MJ.
- La conversión de temperatura emplea 273,15 K. Puede haber diferencias de redondeo con solucionarios que aproximan el desplazamiento a 273 K.
- El estado a focos iguales es inválido. Se exige al menos 1 K de diferencia y, en calefacción, que el COP sea mayor que 1.
