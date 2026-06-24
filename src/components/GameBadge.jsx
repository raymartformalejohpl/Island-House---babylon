import React from "react";

const tiles = [
  ["#ec2070", "up"],
  ["#b521e9", "left"],
  ["#7d38ef", "down"],
  ["#ef2a37", "left"],
  ["#ffffff", "face"],
  ["#1ba8ef", "right"],
  ["#ff8b13", "up-left"],
  ["#f1b40d", "right"],
  ["#82d915", "down"]
];

const glyphs = {
  up: "↑",
  left: "←",
  down: "↓",
  right: "→",
  "up-left": "↖",
  face: "☺"
};

export default function GameBadge() {
  return (
    <div className="game-badge" aria-hidden="true">
      <div className="badge-grid">
        {tiles.map(([color, icon], index) => (
          <div
            className={`badge-tile ${icon === "face" ? "badge-face" : ""}`}
            style={{ background: color }}
            key={`${icon}-${index}`}
          >
            {glyphs[icon]}
          </div>
        ))}
      </div>
    </div>
  );
}
