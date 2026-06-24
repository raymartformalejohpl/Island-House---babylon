import { useCallback, useEffect, useRef, useState } from "react";
import { createIslandScene } from "../game/createIslandScene.js";

const initialMessage = "Click an arrow block. It can leave only when the whole arrow path is clear.";

export function useIslandGame() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const [, setRemainingBlocks] = useState(0);
  const [, setMessage] = useState(initialMessage);

  const resetGame = useCallback(() => {
    if (!canvasRef.current || !gameRef.current) {
      return;
    }

    gameRef.current.reset();
    setMessage(initialMessage);
  }, []);

  useEffect(() => {
    if (!canvasRef.current) {
      return undefined;
    }

    const game = createIslandScene(canvasRef.current, {
      onRemainingChange: setRemainingBlocks,
      onMessage: setMessage,
      initialMessage
    });

    gameRef.current = game;
    return () => {
      gameRef.current = null;
      game.dispose();
    };
  }, []);

  return {
    canvasRef,
    resetGame
  };
}
