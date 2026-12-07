import { useEffect, useId, useRef, useState } from "react";
import mrtNetwork from "./mrtNetwork.json";

const searchable = (value: string) => value.toLowerCase().replace(/[\s-]+/g, "");
const catalog = Object.entries(mrtNetwork.stations).map(([name, { codes }]) => ({
  name, codes, searchName: searchable(name), searchCodes: codes.map(searchable),
}));

export function MrtDataCredit() {
  return <p className="cv-mrt-credit">
    Station locations from <a href={mrtNetwork.source} target="_blank" rel="noreferrer">LTA MRT Station Exit data</a>
    {", accessed "}{mrtNetwork.checkedOn}
    {" · "}<a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noreferrer">Singapore Open Data Licence</a>
  </p>;
}

export function StationField({ value, onChange }: { value: string; onChange: (station: string) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const query = searchable(search ?? "");
  const matches = query ? catalog.filter(({ searchName, searchCodes }) =>
    searchName.includes(query) || searchCodes.some((code) => code.startsWith(query))) : catalog;
  const exact = matches.findIndex(({ searchName, searchCodes }) => searchName === query || searchCodes.includes(query));
  const options = exact > 0 ? [matches[exact], ...matches.filter((_, index) => index !== exact)] : matches;
  const active = options[activeIndex];
  const isOpen = search !== null;
  const selected = catalog.find((station) => station.name === value);

  function choose(station: string) {
    setSearch(null);
    onChange(station);
  }

  useEffect(() => {
    if (search === null) {
      if (input.current && input.current === document.activeElement) input.current.select();
      return;
    }
    const panel = list.current;
    const item = panel?.children.item(activeIndex);
    if (!panel || !(item instanceof HTMLElement)) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < panel.scrollTop) panel.scrollTop = top;
    else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
  }, [search, activeIndex]);

  return <div className="cv-station-field">
    <label htmlFor={id}>Starting MRT station</label>
    <input id={id} ref={input} role="combobox" type="text" autoComplete="off" spellCheck={false}
      placeholder="Search by name or code"
      value={search ?? (selected ? selected.name + " · " + selected.codes.join(" / ") : value)}
      aria-autocomplete="list" aria-expanded={isOpen} aria-controls={id + "-options"}
      aria-activedescendant={isOpen && active ? id + "-option-" + activeIndex : undefined}
      onFocus={(event) => event.currentTarget.select()}
      onClick={() => {
        if (!isOpen) {
          setSearch("");
          setActiveIndex(0);
        }
      }}
      onBlur={() => setSearch(null)}
      onChange={(event) => {
        setSearch(event.currentTarget.value);
        setActiveIndex(0);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!isOpen) {
            setSearch("");
            setActiveIndex(event.key === "ArrowDown" ? 0 : options.length - 1);
          } else if (options.length) {
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActiveIndex(Math.min(options.length - 1, Math.max(0, activeIndex + step)));
          }
        } else if (isOpen && event.key === "Escape") {
          event.preventDefault();
          setSearch(null);
        } else if (isOpen && event.key === "Enter") {
          event.preventDefault();
          if (active) choose(active.name);
        }
      }} />
    <ul id={id + "-options"} className="cv-station-options" role="listbox"
      aria-label="MRT stations" hidden={!isOpen || !options.length} ref={list}>
      {isOpen && options.map(({ name, codes }, index) => (
        <li key={name} id={id + "-option-" + index} role="option" aria-selected={index === activeIndex}
          onMouseDown={(event) => event.preventDefault()} onClick={() => choose(name)}>
          <span>{name}</span>
          <small>{codes.join(" / ")}</small>
        </li>
      ))}
    </ul>
    {isOpen && !options.length && <p role="status" className="cv-station-empty">No matching MRT stations.</p>}
  </div>;
}
