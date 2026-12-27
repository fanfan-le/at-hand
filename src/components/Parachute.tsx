import { useId, type ReactNode } from "react";
import type { Shape } from "../../assets/Greeter";

// The flight controller moves the canopy as one unit. All tethers end behind
// the companion so even the short pocket silhouettes stay attached.
const canopies = {
  cybercat: {
    cord: "#30305b",
    draw: () => <>
      <path fill="#241f40" d="M5 60V37H18V5H32V15H45V9H109V15H122V5H136V37H149V60Z"/>
      <path fill="#4be5ed" d="M10 54V39H26V22H48V14H106V22H128V39H144V54Z"/>
      <path fill="#ff72b8" d="M26 29H42V54H26ZM112 29H128V54H112Z"/>
      <path fill="#241f40" d="M53 30H61V40H53ZM93 30H101V40H93ZM72 41H82V46H72Z"/>
    </>,
  },
  bitbot: {
    cord: "#472343",
    draw: () => <>
      <path fill="#292338" d="M4 59V21H34V12H66V2H88V12H120V21H150V59Z"/>
      <path fill="#00f5ff" d="M10 27H43V51H10Z"/>
      <path fill="#ff1e8e" d="M43 27H77V51H43Z"/>
      <path fill="#ffe600" d="M77 27H110V51H77Z"/>
      <path fill="#39ef54" d="M110 27H144V51H110Z"/>
      <path fill="white" d="M72 7H82V16H72Z"/>
    </>,
  },
  slime: {
    cord: "#074973",
    draw: () => <>
      <path fill="#0369a1" d="M4 54V35H17V23H30V12H48V5H106V12H124V23H137V35H150V54H138V63H120V55H94V64H60V55H34V63H16V54Z"/>
      <path fill="#38bdf8" d="M10 50V38H23V27H36V16H54V10H100V16H118V27H131V38H144V50Z"/>
      <path fill="#fff" d="M36 22H56V29H36ZM27 30H36V38H27Z"/>
      <path fill="#0f172a" d="M55 34H62V45H55ZM92 34H99V45H92Z"/>
    </>,
  },
  pocket: {
    cord: "#6e382c",
    draw: () => <>
      <path fill="#ff6456" d="M4 61C14-10 140-10 150 61Q133 51 116 61Q97 51 77 61Q57 51 38 61Q20 51 4 61Z" />
      <path fill="#fff3dc" d="M22 55Q35 17 64 10Q41 30 38 61Q30 56 22 55M132 55Q119 17 90 10Q113 30 116 61Q124 56 132 55" />
      <path fill="none" d="M47 34Q77 24 107 34" stroke="#be322a" strokeWidth="4" />
      <path strokeDasharray="2 4" fill="none" d="M48 34Q77 24 106 34" stroke="#fff6dc" strokeWidth="2" />
      <path fill="#2fd1c4" d="M94 31q3-5 8 0l-2 15q-6 5-9-1Z" />
      <circle cx="96" cy="43" r="1.8" fill="#146964"/>
    </>,
  },
  bobo: {
    cord: "#7151b4",
    draw: (id: string) => <>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#f1ccff"/>
          <stop offset="1" stopColor="#9460f8"/>
        </linearGradient>
      </defs>
      <path fill={"url(#" + id + ")"} d="M6 60Q-1 28 39 26C46-3 106-3 115 26Q154 26 148 60Q122 76 100 58Q76 78 53 58Q31 75 6 60" stroke="#c390fc" strokeWidth="2" />
      <path fill="none" d="M51 24Q60 14 75 14M17 43Q21 36 30 36" stroke="white" strokeWidth="5" />
      <circle cx="78" cy="42" r="10" fill="#ffdc56"/>
      <circle cx="75" cy="39" r="3" fill="white"/>
      <circle cx="126" cy="43" r="4" fill="#fff"/>
    </>,
  },
  post: {
    cord: "#142e5d",
    draw: () => <>
      <path fill="#ffd347" d="M5 59L20 30L78 6L136 30L149 59L78 50Z" stroke="#142e5d" strokeWidth="4" />
      <path fill="#fffbec" d="M20 30L78 49L136 30L130 24L78 9L26 24Z" stroke="#142e5d" strokeWidth="3" />
      <path fill="none" d="M16 48L23 38M130 37L138 49" stroke="#468fec" strokeWidth="6" />
      <path fill="#ff6d43" d="M0-10L3-3L11-2L5 3L7 10L0 6L-7 10L-5 3L-11-2L-3-3Z" transform="translate(77 32)"/>
    </>,
  },
  cloud: {
    cord: "#6284ae",
    draw: (id: string) => <>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#fff"/>
          <stop offset="1" stopColor="#b1dafa"/>
        </linearGradient>
      </defs>
      <path fill={"url(#" + id + ")"} d="M23 67C-2 69-3 36 22 35C19 21 40 14 50 25C59-3 102-2 106 25C126 14 139 30 135 38C161 43 151 72 128 67Q106 78 94 65Q76 80 58 65Q40 78 23 67" stroke="#8dbde5" strokeWidth="2" />
      <path fill="none" d="M56 45q6 7 12 0M86 45q6 7 12 0" stroke="#5a789b" strokeWidth="3" />
      <circle cx="47" cy="52" r="4" fill="#ffbebd"/>
      <circle cx="108" cy="52" r="4" fill="#ffbebd"/>
    </>,
  },
  tide: {
    cord: "#235771",
    draw: () => <>
      <path fill="#176188" d="M5 59L25 34L77 10L129 34L149 59Q80 47 5 59" />
      <path fill="#e6f8ef" d="M8 53L77 9L146 53Q77 37 8 53" />
      <path fill="none" d="M77 11L36 49M77 11L60 46M77 11L92 46M77 11L117 49" stroke="#4b95af" strokeWidth="2" />
      <path fill="#3299b2" d="M8 54Q26 24 54 33Q34 35 35 46Q55 27 76 34Q59 35 55 47L8 54" />
      <circle cx="95" cy="34" r="8" fill="#ff6449"/>
      <path fill="none" d="M77 6V12M9 54V72M145 54V72" stroke="#ba3838" strokeWidth="4" />
    </>,
  },
  axi: {
    cord: "#382532",
    draw: () => <>
      <path fill="#ff6444" d="M5 61L18 43L8 34L35 31L34 14L62 21L77 4L92 20L117 13L117 31L143 31L135 44L150 61L107 55L86 64L69 56L33 62L26 54Z" stroke="#382532" strokeWidth="4" />
      <path fill="#ffdd62" d="M40 50L54 40L47 27L71 32L82 17L89 32L109 28L100 44L114 49L76 54Z" />
      <path fill="#352636" d="M76 24L85 24L78 41H72Z" />
      <circle cx="74" cy="47" r="3.5" fill="#352636"/>
    </>,
  },
  pixel: {
    cord: "#322744",
    draw: () => <>
      <path fill="#ffb617" d="M7 61V41H18V31H31V20H50V10H104V20H123V31H136V41H147V61H127V53H108V61H86V53H68V61H46V53H27V61Z" stroke="#322744" strokeWidth="4" />
      <path fill="#493164" d="M42 52V34H51V21H59V34H68V28H86V34H95V21H103V34H112V52Z" />
      <path fill="#ffffe7" d="M58 38H65V45H58ZM89 38H96V45H89Z" />
      <path fill="#e97628" d="M13 46H29V52H13ZM125 46H141V52H125Z" />
    </>,
  },
  rabbit: {
    cord: "#692b26",
    draw: () => <>
      <path fill="#f65537" d="M6 61Q10 27 41 26L25 4Q52 2 64 23H90Q103 2 129 4L113 26Q144 27 148 61L113 55L77 62L41 55Z" stroke="#632e26" strokeWidth="3" />
      <path fill="#fff8e1" d="M22 53L45 34H61L40 54ZM132 53L109 34H93L114 54Z" />
      <path fill="#ffe45e" d="M0-10L3-3L11-2L5 3L7 10L0 6L-7 10L-5 3L-11-2L-3-3Z" transform="translate(77 41)"/>
    </>,
  },
  maple: {
    cord: "#865241",
    draw: () => <>
      <path fill="#d4803a" d="M5 60L18 39L38 41L26 15L64 30L77 4L90 30L128 15L116 41L136 39L149 60Q118 54 96 64Q78 56 58 64Q36 54 5 60" stroke="#914625" strokeWidth="2" />
      <path fill="none" d="M77 55V19M77 53L43 31M77 53L111 31M49 55L26 48M105 55L128 48" stroke="#ffd78b" strokeWidth="3" />
    </>,
  },
  luna: {
    cord: "#7f71cb",
    draw: (id: string) => <>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#5753af"/>
          <stop offset="1" stopColor="#b597fa"/>
        </linearGradient>
      </defs>
      <path fill={"url(#" + id + ")"} d="M4 61C14-10 140-10 150 61Q133 51 116 61Q97 51 77 61Q57 51 38 61Q20 51 4 61Z" />
      <path fill="#ffdf83" d="M89 20A18 18 0 1 0 99 45A18 18 0 0 1 89 20" />
      <path fill="#fff4c1" d="M0-10L3-3L11-2L5 3L7 10L0 6L-7 10L-5 3L-11-2L-3-3Z" transform="translate(50 33)"/>
      <circle cx="110" cy="36" r="3" fill="white"/>
      <circle cx="32" cy="45" r="2" fill="white"/>
      <circle cx="123" cy="44" r="1.8" fill="white"/>
      <path fill="none" d="M17 58q4 12-3 18M136 58q-3 14 4 18" stroke="#c2a6ff" strokeWidth="2" />
    </>,
  },
  camera: {
    cord: "#215854",
    draw: () => <>
      <path fill="#26aa9c" d="M4 61C14-10 140-10 150 61Q133 51 116 61Q97 51 77 61Q57 51 38 61Q20 51 4 61Z" stroke="#184e50" strokeWidth="3" />
      <path fill="#fff1c2" d="M38 56L55 11Q77 3 99 11L116 56Z" />
      <path fill="#f56a54" d="M58 53L67 9H74L71 54Z" />
      <path fill="#ffbc42" d="M71 54L74 9H81L84 54Z" />
      <path fill="#4889d2" d="M84 54L81 9H88L97 53Z" />
      <circle cx="77" cy="38" r="16" fill="#245657"/>
      <circle cx="77" cy="38" r="12" fill="#fff8df"/>
      <circle cx="77" cy="38" r="9" fill="#223a45"/>
      <circle cx="74" cy="35" r="3" fill="white"/>
    </>,
  },
  crt: {
    cord: "#13472a",
    draw: () => <>
      <path fill="#14221c" d="M6 60V24H26V13H54V4H100V13H128V24H148V60Z"/>
      <path fill="#0b2a19" d="M14 53V29H34V18H120V29H140V53Z"/>
      <path fill="#4dff91" d="M22 36H42V44H22ZM50 24H68V32H50ZM86 24H104V32H86ZM112 36H132V44H112Z"/>
      <path fill="#1ec968" d="M58 40H96V47H58Z"/>
      <path fill="#ff9f1c" d="M126 47H134V52H126Z"/>
    </>,
  },
  capy: {
    cord: "#7a441b",
    draw: () => <>
      <path fill="#ff962e" d="M6 62C14 0 140 0 148 62Q125 54 102 62Q77 54 52 62Q29 54 6 62Z" stroke="#9a4712" strokeWidth="3"/>
      <path fill="#ffd68a" d="M24 54Q36 22 65 15Q46 33 44 55ZM130 54Q118 22 89 15Q108 33 110 55ZM66 54Q72 24 77 14Q82 24 88 54Z"/>
      <path fill="#2ea043" d="M77 12Q65-2 52 7Q63 18 77 12ZM77 12Q92-2 103 8Q90 19 77 12Z"/>
      <path fill="none" d="M26 24q-6-8 1-14M128 24q6-8-1-14" stroke="#f0b77c" strokeWidth="3"/>
    </>,
  },
  maneki: {
    cord: "#8a1e18",
    draw: () => <>
      <path fill="#d93829" d="M6 60L18 28Q77-2 136 28L148 60Q122 50 98 60Q77 50 56 60Q32 50 6 60Z" stroke="#6d1611" strokeWidth="3"/>
      <path fill="#fff8ea" d="M35 54L45 24Q77 11 109 24L119 54Q98 48 77 54Q56 48 35 54Z"/>
      <path fill="#f7b729" d="M65 25Q77 18 89 25L91 45Q77 51 63 45Z" stroke="#9e6409" strokeWidth="2.5"/>
      <path fill="#fff3b0" d="M72 30H82V41H72Z"/>
      <path fill="none" d="M16 58V73M138 58V73" stroke="#f7b729" strokeWidth="3.5"/>
    </>,
  },
  koi: {
    cord: "#1c4a5e",
    draw: () => <>
      <path fill="#fff8f0" d="M6 61Q18 14 77 10Q136 14 148 61Q126 51 104 61Q77 49 50 61Q28 51 6 61Z" stroke="#1c3547" strokeWidth="3"/>
      <path fill="#ee4b2b" d="M46 16Q77 8 108 16Q114 34 94 42Q77 46 60 42Q40 34 46 16Z"/>
      <path fill="#ff9e2c" d="M14 54Q24 32 42 36Q36 52 24 56ZM140 54Q130 32 112 36Q118 52 130 56Z"/>
      <path fill="none" d="M46 47q10 7 20 0M67 47q10 7 20 0M88 47q10 7 20 0" stroke="#ee4b2b" strokeWidth="2.5"/>
    </>,
  },
  dragon: {
    cord: "#0e5544",
    draw: () => <>
      <path fill="#1fa87a" d="M5 58Q8 34 32 32Q42 10 77 8Q112 10 122 32Q146 34 149 58Q127 68 108 56Q92 67 77 56Q62 67 46 56Q27 68 5 58Z" stroke="#10382f" strokeWidth="3"/>
      <path fill="#7ee6bc" d="M24 48Q38 30 56 36Q64 20 77 18Q90 20 98 36Q116 30 130 48Q106 43 77 48Q48 43 24 48Z"/>
      <path fill="#f6c43a" d="M77 25L84 34L77 43L70 34Z"/>
      <path fill="#e8483c" d="M54 20L63 11L66 22ZM100 20L91 11L88 22Z"/>
    </>,
  },
  owl: {
    cord: "#272d66",
    draw: (id: string) => <>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#262e69"/>
          <stop offset="1" stopColor="#5868b8"/>
        </linearGradient>
      </defs>
      <path fill={"url(#" + id + ")"} d="M4 58Q18 18 54 16L77 4L100 16Q136 18 150 58L124 50L104 61L77 50L50 61L30 50Z" stroke="#151633" strokeWidth="3"/>
      <path fill="#f5ebd6" d="M44 46Q58 24 77 32Q96 24 110 46Q92 40 77 45Q62 40 44 46Z"/>
      <path fill="#f7b731" d="M77 12L80 19L87 20L81 24L83 31L77 27L71 31L73 24L67 20L74 19Z"/>
      <circle cx="34" cy="40" r="3" fill="#fde047"/>
      <circle cx="120" cy="40" r="3" fill="#fde047"/>
    </>,
  },
} satisfies Record<Shape, { cord: string; draw: (id: string) => ReactNode }>;

export function Parachute({ shape }: { shape: Shape }) {
  const id = useId().replace(/:/g, "");
  const canopy = canopies[shape];
  return (
    <svg className="chute" viewBox="0 0 154 128" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 58L69 126M38 56L70 126M116 56L84 126M147 58L85 126" stroke={canopy.cord} fill="none" strokeWidth="1.8"/>
      {canopy.draw(id)}
    </svg>
  );
}
