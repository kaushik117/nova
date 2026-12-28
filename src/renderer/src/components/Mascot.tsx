// Nova's mascot: Ascend's coach with a star on its antenna instead of a summit flag.
import { cn } from '../lib/format';

export type Mood = 'happy' | 'thinking' | 'celebrate';
const INK = '#1d1e33';

export function Mascot({ mood = 'happy', size = 96, className, bob = true }: { mood?: Mood; size?: number; className?: string; bob?: boolean }) {
  const dx = mood === 'thinking' ? 2.5 : 0;
  const dy = mood === 'thinking' ? -3.5 : 0;
  return (
    <svg viewBox="0 0 120 124" width={size} height={size} className={cn('shrink-0', bob && 'animate-bob motion-reduce:animate-none', className)} aria-hidden>
      <path d="M60 26V14" stroke="#5b41e2" strokeWidth="3.5" />
      <path d="M60 0C62 7 64 9 71 11C64 13 62 15 60 22C58 15 56 13 49 11C56 9 58 7 60 0Z" fill="#ffb020" />
      <path d={mood === 'celebrate' ? 'M26 64Q14 50 17 36M94 64Q106 50 103 36' : 'M24 72Q15 80 19 90M96 72Q105 80 101 90'} stroke="#5e45e6" strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M60 24C88 24 102 44 102 70C102 96 84 110 60 110C36 110 18 96 18 70C18 44 32 24 60 24Z" fill="#7a64ee" />
      <ellipse cx="60" cy="88" rx="24" ry="16" fill="#fff" opacity="0.16" />
      <g className="mascot-eyes motion-reduce:animate-none">
        <ellipse cx="46" cy="60" rx="10.5" ry="12" fill="#fff" />
        <ellipse cx="74" cy="60" rx="10.5" ry="12" fill="#fff" />
        <circle cx={47 + dx} cy={62 + dy} r="5.2" fill={INK} />
        <circle cx={75 + dx} cy={62 + dy} r="5.2" fill={INK} />
      </g>
      {mood === 'celebrate' ? <path d="M48 76Q60 94 72 76Z" fill={INK} /> : <path d={mood === 'thinking' ? 'M53 82Q58 80 67 81' : 'M50 78Q60 88 70 78'} stroke={INK} strokeWidth="3.2" fill="none" strokeLinecap="round" />}
    </svg>
  );
}

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden>
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8e7dff" />
          <stop offset="1" stopColor="#5433db" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="480" height="480" rx="116" fill="url(#logo-bg)" />
      <path d="M256 84C270 202 310 242 428 256C310 270 270 310 256 428C242 310 202 270 84 256C202 242 242 202 256 84Z" fill="#fff" />
      <circle cx="382" cy="130" r="28" fill="#ffb020" />
    </svg>
  );
}
