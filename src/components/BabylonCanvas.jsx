import React from "react";

export default function BabylonCanvas({ canvasRef }) {
  return <canvas ref={canvasRef} className="render-canvas" />;
}
