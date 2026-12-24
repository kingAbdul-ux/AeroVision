import { Link } from "react-router-dom";
import { ArrowLeft, Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main className="page-shell flex items-center">
      <div className="aviation-panel mx-auto max-w-xl rounded-2xl p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 text-sky-700">
          <Compass size={28} />
        </span>
        <p className="eyebrow mt-5">404 · Route not found</p>
        <h1 className="page-title mt-2">You’ve left the flight plan</h1>
        <p className="page-copy mt-4">
          This page does not exist or may have moved. Return to AeroVision to continue exploring.
        </p>
        <Link
          to="/"
          className="primary-button mt-6 inline-flex items-center gap-2"
        >
          <ArrowLeft size={16} />
          Back to home
        </Link>
      </div>
    </main>
  );
}