import * as L from "leaflet";

export function TrainSticker() {
  return <svg className="cv-train-sticker" aria-hidden="true" viewBox="0 0 92 72" fill="none"
    stroke="#181817" strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round">
    <g transform="rotate(-8 46 37)">
      <path stroke="#fff" strokeWidth="7.2" fill="#fff" d="M24 54V25Q24 9 40 9H67Q81 9 81 24V52Q81 56 74 56H71L77 65H32L37 56H29Z" />
      <path d="M39 49L30 65M66 49L76 65M36 61H70" />
      <path d="M24 50V25Q24 9 39 9H67Q81 9 81 24V50Q81 56 74 56H30Q24 56 24 50Z" fill="#ffce39" />
      <path d="M24 24Q24 9 39 9H47Q37 12 37 24V56H30Q24 56 24 50Z" fill="#ff8dad" />
      <path d="M43 24Q43 20 48 20H70Q75 20 75 25V36H43Z" fill="#dff4ff" />
      <path d="M59 20V36M30 24V36M55 15H65" />
      <path d="M52 24L47 30M70 24L65 30" stroke="white" strokeWidth="3.5"/>
      <circle cx="46" cy="45" r="3.5" fill="white" /><circle cx="72" cy="45" r="3.5" fill="white" />
      <path d="M55 46Q59 51 63 46" />
      <path d="M16 28H5M16 37H9M16 46H3" stroke="#fff" strokeWidth="3.7" />
    </g>
  </svg>;
}

// Tiny drawings anchored to the overview. They do not intercept map gestures.
const spots = {
  grove: `<path fill="#98ddb5" d="M9 40Q1 32 10 25Q8 11 22 18Q27 6 36 14Q52 11 49 25Q62 36 48 40Z"/>
    <path d="M20 47V30m21 17V29m-21 7-5-5m26 4 5-5M10 48h39" />
    <path fill="#57cda5" d="M22 29Q16 20 24 15Q29-2 37 13Q48 24 38 32Q29 39 22 29Z"/><path d="M30 46V20m0 7 5-6"/> `,
  boat: `<path fill="#ff89ad" d="M7 36L55 35L46 46H16Z"/><path d="M31 35V6L49 28H31Z" fill="#fff"/>
    <path d="M26 10L9 30H26Z" fill="#ffda44"/><path d="M3 47q5 4 10 0t10 0t10 0t10 0t10 0" stroke="#517eca"/>`,
  plane: `<g transform="rotate(-28 30 28)"><path fill="white" d="M3 16L9 16L16 23H26L16 5H23L40 23H51C62 24 61 32 51 32H40L23 50H16L26 32H16L9 39H3L7 28Z"/>
    <path stroke="#334ff5" d="M14 27H35M45 27H50" /></g>`,
  wheel: `<circle cx="30" cy="24" r="20" fill="#fffaf0"/>` +
    Array.from({length:8},(_,i)=>`<g transform="rotate(${i*45} 30 24)"><path d="M30 24V4" stroke-width="1.2"/><circle cx="30" cy="4" r="3.2" fill="${i%2 ? "#ffda44" : "#ff97ba"}"/></g>`).join("") +
    `<path d="M19 51L30 23L41 51M11 51H48"/><circle cx="30" cy="24" r="4" fill="#ffda44"/>`,
  hotel: `<path d="M7 49L13 18H21L16 49ZM24 49L26 18H34L33 49ZM42 49L40 18H48L51 49Z" fill="#a7c9ff"/>
    <path d="M3 12Q40 13 57 6Q56 16 46 18L15 20Q7 20 3 12Z" fill="#fff"/>
    <path d="M10 12l4-4 6 3m14-1 4-5 5 4M3 50H57" />`,
};

export function mapArt(map: L.Map) {
  const places: [number, number, keyof typeof spots, number][] = [
    [1.37,103.805,"grove",43], [1.39,103.696,"grove",42], [1.416,103.765,"grove",33],
    [1.34,103.779,"grove",31], [1.315,103.816,"grove",33], [1.406,103.956,"grove",30],
    [1.26,103.914,"boat",45], [1.281,103.987,"boat",35], [1.261,103.748,"boat",38],
    [1.362,103.992,"plane",50], [1.2894,103.863,"wheel",39], [1.283,103.860,"hotel",46],
  ];
  const drawings = places.map(([lat,lng,kind,width]) => {
    const icon = L.divIcon({
      className: "cv-map-art cv-map-art-" + kind, iconSize: [width, width],
      html: `<svg aria-hidden="true" viewBox="0 0 60 56" fill="none" stroke="#24345d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${spots[kind]}</svg>`,
    });
    return L.marker([lat,lng], { icon, pane: "journeyArt", interactive: false, keyboard: false });
  });
  const group = L.layerGroup(drawings);
  const pane = map.getPane("journeyArt")!;
  const zoom = () => {
    const z = map.getZoom();
    pane.classList.toggle("cv-map-art-far", z < 10);
    pane.classList.toggle("cv-map-art-close", z >= 13.5);
    pane.style.setProperty("--spot-size", String(Math.min(1.35, Math.max(.62, 2 ** ((z - 11.5) * .55)))));
  };
  group.on("add", () => { zoom(); map.on("zoomend", zoom); });
  group.on("remove", () => { map.off("zoomend", zoom); });
  return group;
}
