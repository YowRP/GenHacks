import * as L from "leaflet";

export type StationLabel = { tooltip: L.Tooltip; ids: string[]; meetup?: boolean };

// Try all four sides of each pin, keeping the meeting point and selected traveller first.
// In a dense cluster, leave the initials visible and restore the text as the user zooms.
export function placeLabels(map: L.Map, labels: StationLabel[], current: string | undefined, markers: Map<string, L.Marker>) {
  const { x: width, y: height } = map.getSize();
  const occupied = [L.bounds([width - 57, 0], [width, 100]), L.bounds([0, height - 28], [width, height])];
  const meeting = labels[0]?.tooltip.getLatLng();
  const goal = meeting && map.latLngToContainerPoint(meeting);
  const entries = labels.map(({ tooltip, ids, meetup }) => {
    const el = tooltip.getElement()!;
    const point = map.latLngToContainerPoint(tooltip.getLatLng()!);
    // The destination and its own MRT exit may be just a few pixels apart.
    const shift = !meetup && goal && goal.distanceTo(point) < 43
      ? (point.y > goal.y ? 45 : -45) + goal.y - point.y : 0;
    for (const id of ids) {
      const pin = markers.get(id)?.getElement();
      if (pin) pin.style.translate = '0 ' + shift + 'px';
    }
    const anchor = point.add([0, shift]);
    const selected = Boolean(current && ids.includes(current));
    const half = Math.max(24, ids.length * 17 + 6);
    occupied.push(L.bounds(anchor.subtract([half, 22]), anchor.add([half, 22])));
    return { el, point: anchor, shift, selected, half: half + 5, meetup, w: el.offsetWidth, h: el.offsetHeight };
  });
  entries.sort((a,b) => Number(!!b.meetup) - Number(!!a.meetup) || Number(b.selected) - Number(a.selected));
  for (const { el, point, shift, selected, half, meetup, w, h } of entries) {
    el.classList.toggle("cv-map-label-on", selected);
    const above = L.point(-w / 2, -h - 26);
    const below = L.point(-w / 2, 26);
    const left = L.point(-w - half, -h / 2);
    const right = L.point(half, -h / 2);
    const towardLeft = L.point(-w + 13, -h - 26);
    const towardRight = L.point(-13, -h - 26);
    const underLeft = L.point(-w + 1, 26);
    const underRight = L.point(-13, 26);
    const lower = entries.length === 2 || (goal && point.y > goal.y - 30);
    const options = meetup
      ? (entries.length === 2 ? [right, below, above, left] : [below, above, right, left])
      : lower ? [below, underLeft, underRight, left, right, above, towardLeft, towardRight]
        : [above, below, left, right, towardLeft, towardRight, underRight, underLeft];
    el.style.visibility = "hidden";
    if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) continue;
    for (const delta of options) {
      const x = Math.round(Math.min(width - w - 7, Math.max(7, point.x + delta.x)));
      const y = Math.round(point.y + delta.y);
      const area = L.bounds([x - 3, y - 3], [x + w + 3, y + h + 3]);
      if (y < 6 || occupied.some((rect) => rect.overlaps(area))) continue;
      el.style.translate = `${x - point.x + Math.floor(w / 2)}px ${y - point.y + shift + Math.floor(h / 2)}px`;
      el.style.visibility = "visible";
      occupied.push(area);
      break;
    }
  }
}
