import React from "react";

export default function Hud({ remainingBlocks, onReset }) {
  return (
    <div className="hud">
      <div className="hud-pill">Blocks: {remainingBlocks}</div>
      <button className="hud-button" type="button" onClick={onReset}>
        Reset
      </button>
    </div>
  );
}
