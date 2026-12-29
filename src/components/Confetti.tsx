import { useEffect, useRef } from 'react';
import type { Player } from '../engine/rules.ts';

const COLORS: Record<Player, string[]> = {
  1: ['#ff6f6c', '#ee3b44', '#ffd9d6', '#ffffff'],
  2: ['#ffe27a', '#ffc928', '#fff3c4', '#ffffff'],
};

/** A short burst in the winner's color, over the board. */
export function Confetti({ player }: { player: Player }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = box.current!;
    const { width, height } = host.getBoundingClientRect();
    const pieces = Array.from({ length: 44 }, (_, i) => {
      const piece = document.createElement('i');
      const size = 6 + Math.random() * 8;
      piece.style.width = `${size}px`;
      piece.style.height = `${i % 3 === 0 ? size : size * 0.5}px`;
      piece.style.borderRadius = i % 3 === 0 ? '50%' : '2px';
      piece.style.background = COLORS[player][i % 4];
      host.append(piece);
      const side = i % 2 === 0 ? -1 : 1;
      const x0 = width / 2 + side * width * 0.42;
      const x1 = x0 - side * Math.random() * width * 0.75;
      const up = height * (0.45 + Math.random() * 0.5);
      const spin = (Math.random() - 0.5) * 1400;
      piece.animate(
        [
          { transform: `translate(${x0}px, ${height}px) rotate(0deg)`, opacity: 1, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)' },
          { transform: `translate(${(x0 + x1) / 2}px, ${height - up}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(0.4, 0, 0.8, 0.6)' },
          { transform: `translate(${x1}px, ${height * 1.15}px) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 1500 + Math.random() * 1000, delay: Math.random() * 160, fill: 'both' },
      ).onfinish = () => piece.remove();
      return piece;
    });
    return () => pieces.forEach((piece) => piece.remove());
  }, [player]);
  return <div className="confetti" ref={box} aria-hidden="true" />;
}
