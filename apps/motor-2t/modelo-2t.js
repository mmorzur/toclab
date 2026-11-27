"use strict";

const Motor2T = (() => {
  const geometryDefaults = {bore:54, stroke:54.5, ratio:9};
  const testDefaults = {rpm:6000, torque:12, fuel:4, density:.75, pci:43};
  const timing = {exhaustOpen:110, transferOpen:130, transferClose:230, exhaustClose:250};
  const rodRatio = 3.5;
  const gamma = 1.34;
  const ignitionMultiplier = 3.1;
  const lowPressure = 1;
  const transferOpeningPressure = 1.12;
  const bottomPressure = 1.09;
  const transferClosingPressure = 1.045;
  const rad = angle => angle * Math.PI / 180;

  const phases = [
    {name:"Encendido y expansión", short:"Expansión", range:"0–110°", angle:0, color:"#a55b10", gas:"#edae38", text:"La chispa enciende la mezcla en el PMS. Los gases empujan el pistón hacia el PMI, mientras la mezcla fresca se precomprime en el cárter."},
    {name:"Apertura de escape", short:"Escape", range:"110–130°", angle:120, color:"#a34825", gas:"#ec8a53", text:"El pistón descubre primero la lumbrera de escape. Salen los gases quemados y cae la presión antes de que se abra la transferencia."},
    {name:"Transferencia y barrido", short:"Barrido", range:"130–230°", angle:180, color:"#0f7188", gas:"#5bd7eb", text:"Las dos lumbreras están abiertas. La mezcla del cárter sube al cilindro por la transferencia y empuja los gases quemados hacia el escape."},
    {name:"Cierre de lumbreras", short:"Cierre de lumbreras", range:"230–250°", angle:240, color:"#7f5d31", gas:"#78b4bd", text:"El pistón sube y tapa primero la transferencia. El escape permanece abierto hasta los 250°. Al cerrarse queda atrapada la carga del cilindro."},
    {name:"Compresión y admisión", short:"Compresión", range:"250–360°", angle:300, color:"#2551aa", gas:"#5ba8ff", text:"Con las lumbreras del cilindro cerradas, el pistón comprime la mezcla. Al subir aumenta el volumen del cárter y se admite mezcla fresca por la lámina."}
  ];

  const processes = [
    {label:"1 → 2", title:"Compresión", detail:"Carga atrapada tras el cierre del escape.", phase:4, angle:300},
    {label:"2 → 3", title:"Encendido", detail:"Aumento idealizado de presión a volumen constante en el PMS.", phase:-1, angle:0},
    {label:"3 → 4", title:"Expansión", detail:"Los gases realizan trabajo hasta la apertura del escape.", phase:0, angle:55},
    {label:"4 → 5", title:"Descarga de escape", detail:"La presión cae al abrirse el escape.", phase:1, angle:120},
    {label:"5 → 1", title:"Barrido y cierre", detail:"La mezcla fresca desplaza los gases quemados cerca del PMI.", phase:2, angle:180}
  ];

  function travel(angle) {
    const a = rad(angle);
    const sine = Math.sin(a);
    return (1 - Math.cos(a) + rodRatio - Math.sqrt(rodRatio ** 2 - sine ** 2)) / 2;
  }

  function geometry({bore,stroke,ratio}) {
    const swept = Math.PI / 4 * (bore / 10) ** 2 * (stroke / 10);
    const clearance = swept / (ratio - 1);
    const vmax = clearance + swept;
    const exhaustVolume = clearance + swept * travel(timing.exhaustClose);
    return {bore, stroke, ratio, swept, clearance, vmax, exhaustVolume, effective:exhaustVolume / clearance};
  }


  function cycle(angle, g) {
    const {exhaustOpen, transferOpen, transferClose, exhaustClose} = timing;
    const fraction = travel(angle);
    const volume = g.clearance + g.swept * fraction;
    const phase = angle < exhaustOpen ? 0 : angle < transferOpen ? 1 : angle < transferClose ? 2 : angle < exhaustClose ? 3 : 4;
    let pressure = lowPressure * (g.exhaustVolume / volume) ** gamma;
    if (phase === 0) pressure *= ignitionMultiplier;
    if (phase === 1) {
      const t = (angle - exhaustOpen) / (transferOpen - exhaustOpen);
      pressure = transferOpeningPressure + (lowPressure * ignitionMultiplier - transferOpeningPressure) * (1 - t) ** 2;
    }
    if (phase === 2) {
      const atPort = g.clearance + g.swept * travel(transferOpen);
      const t = (volume - atPort) / (g.vmax - atPort);
      const portPressure = angle < 180 ? transferOpeningPressure : transferClosingPressure;
      pressure = portPressure + (bottomPressure - portPressure) * t;
    }
    if (phase === 3) {
      const t = (angle - transferClose) / (exhaustClose - transferClose);
      pressure = transferClosingPressure + (lowPressure - transferClosingPressure) * t;
    }
    const movement = angle === 0 || angle === 360 ? "En el PMS" : angle === 180 ? "En el PMI" : angle < 180 ? "Desciende" : "Asciende";
    return {
      angle, fraction, phase, pressure, volume, movement,
      exhaust:angle >= exhaustOpen && angle < exhaustClose,
      transfer:angle >= transferOpen && angle < transferClose,
      intake:angle >= exhaustClose && angle < 360,
      spark:angle < 7
    };
  }

  function measurements({rpm,torque,fuel,density,pci}) {
    const frequency = rpm / 60;
    const omega = Math.PI * 2 * frequency;
    const useful = torque * omega / 1000;
    const mass = fuel * density;
    const chemical = mass * pci / 3.6;
    return {
      frequency, omega, useful, mass, chemical,
      efficiency:chemical > 0 ? useful / chemical * 100 : null,
      specific:useful > 0 && mass > 0 ? mass * 1000 / useful : null,
      work:frequency > 0 ? useful * 1000 / frequency : null
    };
  }

  return { geometryDefaults, testDefaults, timing, rodRatio, gamma, phases, processes, rad, travel, geometry, cycle, measurements };
})();
