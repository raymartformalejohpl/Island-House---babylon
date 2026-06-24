import React from "react";
import BabylonCanvas from "./components/BabylonCanvas.jsx";
import GameBadge from "./components/GameBadge.jsx";
import { useIslandGame } from "./hooks/useIslandGame.js";

export default function App() {
  const { canvasRef } = useIslandGame();

  return (
    <main className="app-shell">
      <BabylonCanvas canvasRef={canvasRef} />
      <GameBadge />
    </main>
  );
}
