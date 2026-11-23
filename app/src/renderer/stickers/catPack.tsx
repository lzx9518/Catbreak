import type { ReactNode } from 'react'
import type { SvgStickerPack } from './index'

const FUR = '#F4A259'
const STRIPE = '#D9822B'
const BELLY = '#FFE8CC'
const EAR = '#F7B2B7'
const INK = '#3B2A20'

/** A sitting orange tabby; each state swaps the eyes, mouth and an optional prop. */
function cat(eyes: ReactNode, mouth: ReactNode, extra?: ReactNode): ReactNode {
  return (
    <svg viewBox="0 0 100 100" className="pet-svg">
      {/* tail */}
      <path className="cat-tail" d="M 70 86 Q 92 84 90 64 Q 89 56 84 58" stroke={FUR} strokeWidth="7" fill="none" strokeLinecap="round" />
      {/* body */}
      <ellipse cx="50" cy="76" rx="24" ry="18" fill={FUR} />
      <ellipse cx="50" cy="80" rx="13" ry="12" fill={BELLY} />
      {/* paws */}
      <ellipse cx="40" cy="92" rx="6" ry="4" fill={BELLY} />
      <ellipse cx="60" cy="92" rx="6" ry="4" fill={BELLY} />
      {/* ears */}
      <path d="M 24 30 L 28 8 L 44 22 Z" fill={FUR} />
      <path d="M 76 30 L 72 8 L 56 22 Z" fill={FUR} />
      <path d="M 28 26 L 30 14 L 39 22 Z" fill={EAR} />
      <path d="M 72 26 L 70 14 L 61 22 Z" fill={EAR} />
      {/* head */}
      <ellipse cx="50" cy="38" rx="28" ry="22" fill={FUR} />
      <path d="M 44 18 L 46 26 M 50 17 L 50 26 M 56 18 L 54 26" stroke={STRIPE} strokeWidth="2.5" strokeLinecap="round" />
      <ellipse cx="50" cy="46" rx="12" ry="8" fill={BELLY} />
      {/* nose + whiskers */}
      <path d="M 47.5 42 L 52.5 42 L 50 45 Z" fill="#E07A7A" />
      <path d="M 30 44 L 18 42 M 30 47 L 18 49 M 70 44 L 82 42 M 70 47 L 82 49" stroke={INK} strokeWidth="1" strokeLinecap="round" opacity="0.5" />
      {eyes}
      {mouth}
      {extra}
    </svg>
  )
}

const dotEyes = (
  <>
    <ellipse cx="39" cy="36" rx="3.2" ry="4" fill={INK} />
    <ellipse cx="61" cy="36" rx="3.2" ry="4" fill={INK} />
    <circle cx="40" cy="34.5" r="1.1" fill="#fff" />
    <circle cx="62" cy="34.5" r="1.1" fill="#fff" />
  </>
)

const wMouth = <path d="M 45 47 Q 47.5 50 50 47 Q 52.5 50 55 47" stroke={INK} strokeWidth="1.5" fill="none" strokeLinecap="round" />

const happyEyes = (
  <>
    <path d="M 35 37 Q 39 32 43 37" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />
    <path d="M 57 37 Q 61 32 65 37" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />
  </>
)

const blush = (
  <>
    <ellipse cx="32" cy="43" rx="4" ry="2.4" fill={EAR} opacity="0.8" />
    <ellipse cx="68" cy="43" rx="4" ry="2.4" fill={EAR} opacity="0.8" />
  </>
)

export const catPack: SvgStickerPack = {
  id: 'cat',
  name: '小猫',
  type: 'svg',
  faces: {
    idle: cat(dotEyes, wMouth),
    thinking: cat(
      <>
        <ellipse cx="40" cy="34" rx="3.2" ry="4" fill={INK} />
        <ellipse cx="62" cy="34" rx="3.2" ry="4" fill={INK} />
        <circle cx="41" cy="32" r="1.1" fill="#fff" />
        <circle cx="63" cy="32" r="1.1" fill="#fff" />
      </>,
      wMouth,
      <>
        <circle cx="82" cy="22" r="2.5" fill={INK} className="thought-dot-1" />
        <circle cx="88" cy="14" r="3.2" fill={INK} className="thought-dot-2" />
        <circle cx="95" cy="5" r="4" fill={INK} className="thought-dot-3" />
      </>
    ),
    working: cat(
      <>
        <path d="M 35 36 L 43 36" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
        <path d="M 57 36 L 65 36" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      </>,
      wMouth,
      <rect x="36" y="64" width="28" height="16" rx="2" fill="#5B6770" stroke={INK} strokeWidth="1" />
    ),
    reading: cat(
      <>
        <ellipse cx="39" cy="38" rx="3.2" ry="2.4" fill={INK} />
        <ellipse cx="61" cy="38" rx="3.2" ry="2.4" fill={INK} />
      </>,
      wMouth,
      <>
        <path d="M 30 66 L 50 70 L 70 66 L 70 84 L 50 88 L 30 84 Z" fill="#fff" stroke={INK} strokeWidth="1.2" />
        <path d="M 50 70 L 50 88" stroke={INK} strokeWidth="1" />
      </>
    ),
    waiting: cat(
      <>
        <circle cx="39" cy="36" r="4.5" fill={INK} />
        <circle cx="61" cy="36" r="4.5" fill={INK} />
        <circle cx="40.5" cy="34.5" r="1.5" fill="#fff" />
        <circle cx="62.5" cy="34.5" r="1.5" fill="#fff" />
      </>,
      <ellipse cx="50" cy="49" rx="2.5" ry="3" fill={INK} />,
      <text x="86" y="22" textAnchor="middle" fontSize="20" fontWeight="700" fill={INK} className="waiting-eye">
        ?
      </text>
    ),
    done: cat(
      happyEyes,
      <path d="M 44 47 Q 50 54 56 47" stroke={INK} strokeWidth="1.6" fill="#E07A7A" strokeLinecap="round" />,
      <>
        {blush}
        <path d="M 86 14 L 88 20 L 94 22 L 88 24 L 86 30 L 84 24 L 78 22 L 84 20 Z" fill="#FFD43B" />
      </>
    ),
    error: cat(
      <>
        <path d="M 35 33 L 43 40 M 43 33 L 35 40" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        <path d="M 57 33 L 65 40 M 65 33 L 57 40" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
      </>,
      <path d="M 45 50 Q 50 46 55 50" stroke={INK} strokeWidth="1.6" fill="none" strokeLinecap="round" />,
      <path d="M 78 22 Q 74 30 78 32 Q 82 30 78 22 Z" fill="#8EC5FF" />
    )
  }
}
