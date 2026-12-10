import { useEffect, useState } from "react";
import { Rollpit } from "./pit/rollpit";
import { Workbench } from "./contact/workbench";

type View = "lab" | "contact";
const fromHash = (): View => (window.location.hash === "#contact" ? "contact" : "lab");

export function App() {
  const [view, setView] = useState<View>(fromHash);
  useEffect(() => {
    const on = () => setView(fromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (v: View) => {
    if (document.pointerLockElement) document.exitPointerLock();
    window.location.hash = v === "contact" ? "contact" : "";
    setView(v);
  };
  return view === "contact" ? <Workbench onBack={() => go("lab")} /> : <Rollpit onContact={() => go("contact")} />;
}
