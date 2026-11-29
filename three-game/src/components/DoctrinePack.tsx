import { useId } from 'react';

export default function DoctrinePack({ level }: { level: number }) {
  const fill = useId();
  return (
    <svg className="lobby-pack" data-level={level} viewBox="0 0 72 68" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={fill} x1="12" y1="9" x2="60" y2="66" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5e7461" /><stop offset=".55" stopColor="#304a3e" /><stop offset="1" stopColor="#172e28" />
        </linearGradient>
      </defs>
      <g stroke="#d1a54e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {level === 1 ? <>
          <path d="M29 17v-3a7 7 0 1 1 14 0v3" />
          <path d="M22 25q3-9 14-9t14 9l4 25q1 9-10 9H28q-11 0-10-9z" fill={`url(#${fill})`} />
          <path d="M25 38h22l1 12q0 4-5 4H29q-5 0-5-4z" fill="#243c32" />
          <path d="M24 29q12-6 24 0M29 44h14m-2 0v4" />
        </> : level === 2 ? <>
          <path d="M28 16v-5q8-6 16 0v5" />
          <path d="M13 35H8v19q0 4 4 4h7m40-23h5v19q0 4-4 4h-7" fill="#263c31" />
          <path d="M16 26q0-13 15-13h10q15 0 15 13v29q0 7-7 7H23q-7 0-7-7z" fill={`url(#${fill})`} />
          <path d="M16 25h40v9H16zM23 44h26v12H23z" fill="#2b4237" />
          <path d="M29 26v13m14-13v13m-16 8h18m-3 0v5" />
        </> : <>
          <path d="M29 12V8q7-5 14 0v4" />
          <path d="M14 23h-6q-4 0-4 5v26q0 6 5 6h8m41-37h6q4 0 4 5v26q0 6-5 6h-8" fill="#263d32" />
          <path d="M13 18q0-6 7-6h32q7 0 7 6v36q0 9-8 9H21q-8 0-8-9z" fill={`url(#${fill})`} />
          <path d="M13 17h46v11H13zM20 42h32v14H20z" fill="#243e33" />
          <path d="M24 17v20m24-20v20M24 46h24M24 50h24M8 32h5m-5 9h5m46-9h5m-5 9h5" />
          <path d="M31 24h10v9H31z" fill="#bf934a" />
        </>}
      </g>
    </svg>
  );
}
