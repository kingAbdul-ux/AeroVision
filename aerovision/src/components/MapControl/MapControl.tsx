import { useState } from "react";
type Aircraft={icao24:string;callsign:string|null;country:string;latitude:number;longitude:number;altitude:number|null;velocity:number|null;heading:number|null};type Props={aircraft:Aircraft[];selectedAircraft:Aircraft|null;onSelect:(aircraft:Aircraft)=>void};
export default function MapControl({aircraft,selectedAircraft,onSelect}:Props){
  const [search,setSearch]=useState("");
  const term=search.toLowerCase().trim();
  const shown=aircraft.filter(p=>[p.callsign,p.icao24].some(v=>v?.toLowerCase().includes(term)));
  return (
    <aside className="glass-surface absolute left-3 top-3 z-1000 w-72 max-w-[calc(100%-1.5rem)] rounded-xl p-4 sm:left-4 sm:top-4">
      <div className="flex justify-between gap-3">
        <div><h2 className="font-bold text-[#102a43]">Active aircraft</h2><p className="mt-1 text-xs text-slate-500">{aircraft.length} provider-supplied positions</p></div>
        <span className="mt-1 h-2.5 w-2.5 rounded-full bg-emerald-500"/>
      </div>
      <input value={search} onChange={e=>setSearch(e.target.value)} className="input-field mt-4 py-2 text-sm" placeholder="Search callsign or ICAO24"/>
      <div className="mt-3 max-h-56 space-y-1 overflow-y-auto">
        {shown.map(p=><button type="button" key={p.icao24} onClick={()=>onSelect(p)} className={`w-full rounded-lg p-3 text-left text-sm transition ${selectedAircraft?.icao24===p.icao24?"bg-sky-100 text-sky-900":"hover:bg-slate-50 text-slate-700"}`}><span className="block truncate font-bold">{p.callsign||"Unknown aircraft"}</span><span className="mt-1 block truncate text-xs text-slate-500">{p.country} · {p.icao24}</span></button>)}
        {shown.length===0&&<p className="p-3 text-center text-sm text-slate-500">No aircraft found.</p>}
      </div>
      {selectedAircraft&&(
        <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <p className="font-bold text-[var(--color-aviation-midnight)]">{selectedAircraft.callsign||"Unknown callsign"}</p>
          <p className="mt-1">ICAO24 {selectedAircraft.icao24}</p>
          <p>Altitude {selectedAircraft.altitude==null?"Unavailable":`${Math.round(selectedAircraft.altitude)} m`}</p>
          <p>Speed {selectedAircraft.velocity==null?"Unavailable":`${Math.round(selectedAircraft.velocity*3.6)} km/h`}</p>
          <p>Heading {selectedAircraft.heading==null?"Unavailable":`${Math.round(selectedAircraft.heading)}°`}</p>
        </div>
      )}
    </aside>
  );
}
