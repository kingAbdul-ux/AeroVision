type FlightPanelProps = {
  flight: {
    id: string;
    airline: string;
    aircraft: string;
    route: string;
    altitude: string;
    speed: string;
    status: string;
  };
};


export default function FlightPanel({
  flight,
}: FlightPanelProps) {

  return (
    <div className="rounded-3xl border border-white/10 bg-[var(--color-aviation-deep)] backdrop-blur-xl p-6">

      <h2 className="text-2xl font-bold text-white">
        {flight.id}
      </h2>


      <p className="text-[var(--color-aviation-sky-light)] mt-2">
        {flight.airline}
      </p>


      <div className="mt-6 space-y-4 text-slate-400">


        <div>
          <p className="text-sm text-slate-500">
            Aircraft
          </p>

          <p className="text-white">
            {flight.aircraft}
          </p>
        </div>


        <div>
          <p className="text-sm text-slate-500">
            Route
          </p>

          <p className="text-white">
            {flight.route}
          </p>
        </div>


        <div>
          <p className="text-sm text-slate-500">
            Status
          </p>

          <p className="text-[var(--color-aviation-amber-dark)]">
            {flight.status}
          </p>
        </div>


        <div>
          <p className="text-sm text-slate-500">
            Altitude
          </p>

          <p className="text-white">
            {flight.altitude}
          </p>
        </div>


        <div>
          <p className="text-sm text-slate-500">
            Speed
          </p>

          <p className="text-white">
            {flight.speed}
          </p>
        </div>


      </div>


    </div>
  );
}